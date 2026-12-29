import { coreName, escaped, isHypothetical } from '@/lib/agents/text';
import type { FactKind } from './brief-copy';
import { DAY, shortDay } from './words';

/** A day, or a stretch of time in the filing's own words: "February 2027", "early 2027". */
export interface When { text: string; first: number; last: number; day: boolean }
/**
 * Reads a leadership filing: whose job it is, how the person left, who takes over and when.
 * It reads one sentence at a time and says only what one clause proves: this person, this office, this company. Otherwise it is a filing and no more.
 */
export interface Leadership {
  kind: FactKind;
  how: 'forced' | 'sudden' | 'planned' | null;
  successor: { name: string; interim: boolean } | null;
  /** Somebody takes the office, named or not. */
  arrives: boolean;
  /** What happened to who had the office, and who that was. `done`: the filing tells it as past. */
  left: 'resigned' | 'retired' | 'stepped down' | 'left' | 'was dismissed' | 'was removed' | 'has died' | null;
  done: boolean;
  holder: string | null;
  /** The filing gives conduct as the reason for leaving. */
  conduct: boolean;
  /** On leave, and still in the job. */
  away: boolean;
  /** When the new person takes the office, or else when the old one goes. */
  when: When | null;
  /** The last day of `when`. */
  effect: number | null;
  /** The day the new person starts, as the filing gives it. `when` can be the day the old one goes. */
  starts: When | null;
  /** It is still to come, and the filing gives no day. */
  pending: boolean;
  /** The title that stands next to the holder's name. */
  office: string | null;
  /** Every name in the filing, read loosely. "Names nobody" may only be said when nobody else is among them. */
  people: string[];
}
const NOTHING: Omit<Leadership, 'kind'> = { how: null, successor: null, arrives: false, left: null, done: false, holder: null, conduct: false, away: false, when: null, effect: null, starts: null, pending: false, office: null, people: [] };

export const CONDUCT = /violat\w+ of [^.;]{0,60}(?:code|polic)|misconduct|code of (?:business )?conduct/i;
const PAY = /award|compensation|deferred|retention|severance|bonus|incentive|salary|equity|stock option|vest|PSU|\bplan\b/i;

// ---------- One spelling for the company, its people and their titles ----------
const LEGAL_FORM = 'Inc|Incorporated|Corp|Corporation|Company|Co|Companies|Group|Holdings|plc|Ltd|Limited|LLC';
const MONTH = 'January|February|March|April|May|June|July|August|September|October|November|December';
/** The dot of "Inc.", "Jr." or an initial ends no sentence. It gets a look-alike that the rules below do not stop at. */
const DOT = '․';
const softDots = (text: string) => text.replace(/'/g, '’').replace(/\b(Mrs?|Ms|Messrs|Dr)\./g, `$1${DOT}`)
  .replace(/(?<![\p{L}\d])(Inc|Corp|Cos?|Ltd|Jr|Sr|St|\p{Lu}(?:․\p{Lu})?)\.(?!\s*$|\s+(?:The|On|In|As|He|She|His|Her|Mr|Ms|Mrs|Dr|This|It|Its|Upon|Under|Effective)\b)/gu, `$1${DOT}`)
  .replace(/(?<=[\p{Lu}]․\p{Lu})\.(?=[\s,])/gu, DOT);
const anyCase = (s: string) => escaped(s).replace(/\p{L}/gu, (c) => `[${c.toLowerCase()}${c.toUpperCase()}]`);

const RANK = '(?:(?:[Ss]enior|[Ee]xecutive|[Cc]orporate|[Gg]roup|[Gg]lobal|[Ff]irst|[Ww]orldwide|[Ll]ead) ){0,3}';
const TITLE = `${RANK}(?:(?:[Vv]ice[- ])?(?:[Pp]resident|[Cc]hair(?:man|woman|person)?)|[Dd]irector|[Tt]reasurer|[Ss]ecretary|[Cc]ontroller|[Gg]eneral [Cc]ounsel|(?:[Cc]o-)?[Ff]ounder|[Mm]ember of (?:the|its|our) Board(?: of Directors)?|(?:[Cc]hief|[Pp]rincipal) (?:[\\p{L}&,-]+ ){1,8}?[Oo]fficer|(?:\\p{Lu}[\\p{L}&-]+ ){1,3}Officer|[Cc]hief [Ee]xecutive|C[EFOT]O)`;
const CHIEF_EXECUTIVE = '(?:[Cc]hief [Ee]xecutive(?: [Oo]fficer|(?! [Oo]fficer))|CEO)';
const CHIEF_FINANCIAL = '(?:[Cc]hief [Ff]inancial (?:(?:and|&) [\\p{L}]+ )?[Oo]fficer|CFO)';
const ACCOUNTING = '(?:[Aa]ccounting [Oo]fficer|[Cc]ontroller(?:ship)?)';
/** A job in the management of the company or of a part of it. A chair of the board is not one, an executive chair is. */
const MANAGER = '(?:[Pp]resident|(?<![Nn]on-)[Ee]xecutive [Cc]hair\\w*|[Ww]orldwide [Cc]hair\\w*|[Vv]ice [Cc]hair\\w*(?! of the Board)|[Gg]eneral [Cc]ounsel|[Tt]reasurer|[Cc]orporate [Ss]ecretary|[Cc]hief (?:[\\p{L}&,-]+ ){1,8}?[Oo]fficer|[Cc]hief [Ee]xecutive|(?:\\p{Lu}[\\p{L}&-]+ ){1,3}Officer|C[EFOT]O)';

const WORD = `(?!(?:Chief|President|Executive|Senior|Vice|Interim|Acting|Chair\\w*|C[EFO]O|Board|Committee|Company|Corporation|Director|Officer|Form|Section|Annual|Agreement|Plan|The|He|She|They|On|In|As|It|Its|His|Her|Effective|Each|${LEGAL_FORM}|${MONTH})(?![\\p{L}]))\\p{Lu}[\\p{L}’․-]*`;
const MORE = `(?: \\([^)]{1,20}\\)| [“"][^”"]{1,20}[”"]| (?:de|van|von|der|la|del|di|da)(?= )| ${WORD})`;
/** A first and a last name, or "Mr. Roe". One capitalized word alone may be anything. */
const PERSON = `(?:(?:M[rs]+|Dr)․ ${WORD}${MORE}{0,4}|${WORD}${MORE}{1,5})(?:,? [JS]r․)?`;
/**
 * Titles become signs before anything is matched: ◆ the office in question, ◇ any other. Titles that lead up to the office go into its sign.
 * "As President and CEO" is then "as ◆", and "as Pizza Hut CEO", which is another office, is not.
 */
const ITS = '(?:(?:[Tt]he|[Ii]ts|[Oo]ur|[Tt]heir|[Hh]is|[Hh]er|an?|new|next|current|permanent|the (?:Company|Firm|Corporation)’s|[Ii]nterim|[Aa]cting) ){0,4}';
const AREA = '\\p{Lu}[\\p{L}’-]*(?: (?:(?:and|&|of) )?\\p{Lu}[\\p{L}’-]*){0,4}';
const LEADING = new RegExp(`(?:${ITS}◇(?:, ${AREA}){0,3}(?:, (?:and |& )?| (?:and|&) )(?:as )?){0,5}${ITS}◆(?:(?:, (?:and |& )?| (?:and|&) )(?:the )?◇(?! (?:of|at|for) \\p{Lu})(?=[ ,.;]))*`, 'gu');
const signed = (text: string, office: string) => text.replace(new RegExp(office, 'gu'), '◆').replace(new RegExp(TITLE, 'gu'), '◇').replace(LEADING, (whole) => (/(?:[Ii]nterim|[Aa]cting) ◆/.test(whole) || /^(?:the |an? |its |our )?(?:[Ii]nterim|[Aa]cting) /.test(whole) ? 'Interim ◆' : /^(?:[Tt]he|[Ii]ts|[Oo]ur) /.test(whole) ? `${whole.slice(0, 3)} ◆` : '◆'));
/** The office ends here, or goes on with a date, a verb or another title. A name after it is that of a unit, unless it is "its" office. */
const ENDS = `(?! [Dd]esignate| [Ee]lect)(?=$|[.;:)”]| [(\\[]| of the (?:Company|Firm|Corporation|Registrant)(?!’)|,? (?:and|&) (?!(?:[\\p{L}-]+ ){1,3}(?:of|at|for) (?!the\\b)\\p{Lu})|,? (?!of\\b|at\\b|for\\b|and\\b)[\\p{Ll}\\d]| for \\p{Ll}(?!he\\b)|, (?:Chief|President|Vice|Senior|Executive|Chair\\w*|Director|Treasurer|Secretary|General Counsel|Principal|Controller|Interim|Member|Mr|Ms|Mrs|Dr|Effective|${MONTH})\\b|(?<=\\b(?:[Ii]ts|[Oo]ur|Company’s) (?:[\\p{L} ]+ and )?(?:${CHIEF_EXECUTIVE}|${CHIEF_FINANCIAL})), ${PERSON})`;

/** The company is called "the Company" everywhere. "Of Walmart U.S." stays, because that is a part of it. */
function normal(said: string, name: string, legalName: string): string {
  const words = legalName.split(/[\s,]+/).filter((w) => /^\p{L}+$/u.test(w));
  const longer = [LEGAL_FORM, ...words.map(anyCase)].join('|');
  let text = softDots(said);
  for (const own of new Set([name, coreName(words.join(' '))].filter(Boolean).map((n) => n.replace(/'/g, '’')))) {
    const whole = `(?:[Tt]he )?${anyCase(own)}(?:,? (?:${longer}|&)\\b[.․]?)*`;
    text = text.replace(new RegExp(`(?: (?:of|at|for)|(?<=Officer|Executive|CEO|CFO),) ${whole}(?![\\p{L}’])(?!\\s\\p{Lu})`, 'gu'), ' of the Company')
      .replace(new RegExp(`(?<![\\p{L}\\d])${whole}(?:’s|(?<=s)’)(?= )`, 'gu'), 'the Company’s').replace(new RegExp(`(?<=\\b(?:as|the|its) )${whole} (?=${TITLE})`, 'gu'), 'the Company’s ')
      .replace(new RegExp(`(?<=\\b(?:from|leav(?:e|es|ing)|left|join(?:s|ed)?) )${whole}(?![\\p{L}’])(?!\\s\\p{Lu})`, 'gu'), 'the Company');
  }
  return text;
}
/** Without what is said about other jobs: a boss, an old job, a job at another company. */
const withoutOthers = (text: string) => text.replace(/,? (?:who (?:will )?)?report(?:s|ing)? (?:directly )?to [^.;]*/g, '')
  // "Special Advisor to the Chief Executive Officer" and "Deputy Chief Executive Officer" are other jobs.
  .replace(new RegExp(`\\b([Aa]dvis[eo]r|[Aa]ssistant|[Cc]ounsel(?:or)?|[Dd]eputy|[Cc]hief of [Ss]taff)(?: (?:to|of|for))?(?: (?:the|its|our|new|[Ii]ncoming|[\\p{L}]+’s|Group|President and|Chair\\w* and)){0,4} (?:${CHIEF_EXECUTIVE}|${CHIEF_FINANCIAL})`, 'gu'), (_, job: string) => (/deputy/i.test(job) ? 'Vice President' : job))
  .replace(/,? who (?:has |had |have |previously |formerly |most recently |currently )*(?:serve[sd]|was|is(?! (?:retir|resign|leav|step))|held|been)\b[^,.;]*(?:,(?= (?:has|had|have|will|was|is|to|as)\b))?/g, '')
  // "retired Chief Executive Officer and Chairman of Acme Corp.": what somebody used to be.
  .replace(/,? (?:the |a )?(?:[Rr]etired|[Ff]ormer|[Ff]ormerly|[Pp]reviously|[Ee]x-?) ?(?=Chief|C[EF]O|Chair|President|Vice|Executive|Senior)[^,;]*?(?=[,;]|\.?$| (?:as|to|and (?:as|to|will|has|was)) )/g, '')
  // "elected Jane Doe, Chief Executive Officer of Acme, as a director": the new job comes after "as".
  .replace(/((?:[Aa]ppoint|[Ee]lect|[Nn]am)(?:s|es|ed|ing|ment of)? [^,;]{1,80}), [^;]{1,160}?,(?= (?:as|to serve as|to (?:the|its|our|[\w.․&’]+’s?)(?: [\w.․&’]+){0,3} (?:Board|role|position))\b)/g, '$1')
  .replace(/\bnot (?:yet )?expected to be [^.;]*/g, '');

// ---------- When ----------
const MONTHS = MONTH.split('|');
const WHEN = new RegExp(`\\b(?:(${MONTH}) (\\d{1,2}), (20\\d\\d)|(?:(early|mid|late)[- ](?:in )?)?(?:(${MONTH}) (?:of )?)?(?:(?:the )?(first|second|third|fourth) quarter (?:of )?(?:fiscal (?:year )?)?)?(20\\d\\d)(?!\\d))`, 'g');
const PARTS: Record<string, [number, number]> = { early: [0, 3], mid: [5, 7], late: [9, 12] };
function datesIn(text: string): Array<When & { index: number; end: number }> {
  return [...text.matchAll(WHEN)].map((m) => {
    const [whole, month, date, year, part, inMonth, quarter, inYear] = m;
    const [y, at] = [Number(year ?? inYear), MONTHS.indexOf(month ?? inMonth)];
    const place = { index: m.index, end: m.index + whole.length };
    if (date) { const ms = Date.UTC(y, at, Number(date)); return { ...place, text: shortDay(ms), first: ms, last: ms, day: true }; }
    const q = ['first', 'second', 'third', 'fourth'].indexOf(quarter);
    const [from, to] = inMonth ? [at, at + 1] : quarter ? [q * 3, q * 3 + 3] : PARTS[part] ?? [0, 12];
    return { ...place, text: inMonth ? `${inMonth} ${y}` : quarter ? `the ${quarter} quarter of ${y}` : part ? `${part} ${y}` : `${y}`, first: Date.UTC(y, from, 1), last: Date.UTC(y, to, 0), day: false };
  });
}
/** "until February 9" and "the year ended December 31" start nothing. */
const OTHER_DAY = /\b(?:until|through|since|ended|ending|dated|filed(?: on)?|disclosed(?: on)?|announced(?: on)?|before|prior to|than|between)(?: on| the)? $/;
const NEXT_CLAUSE = new RegExp(`;|\\bwhose?\\b|\\b(?:and|while) (?:that )?(?:${PERSON}|he|she) (?:will|has|was|is)\\b`, 'u');
/** The day that belongs to one clause: right after it, or introduced by "effective" in the same clause. */
function whenOf(sentence: string, start: number, end: number, published: number): When | null {
  const rest = sentence.slice(end);
  const after = rest.slice(0, NEXT_CLAUSE.exec(rest)?.index ?? rest.length);
  const reports = /^[^.;]{0,40}?\bfollowing (?:(?:the|its|our|announcement|release|publication|of|Company’s|Firm’s) )*(first|second|third|fourth)[- ]quarter (?:of )?(20\d\d) (?:financial )?(?:earnings|results|report)/i.exec(after);
  if (reports) {
    const close = Date.UTC(Number(reports[2]), ['first', 'second', 'third', 'fourth'].indexOf(reports[1].toLowerCase()) * 3 + 3, 0);
    // Results are out within about ten weeks of the quarter's end.
    return { text: `its ${reports[1].toLowerCase()} quarter ${reports[2]} results`, first: close + 14 * DAY, last: close + 75 * DAY, day: false };
  }
  const own = datesIn(after).find((d) => {
    const before = after.slice(0, d.index);
    return !OTHER_DAY.test(before) && (/\b(?:effective|beginning|starting|commencing|with effect)\b[^;]{0,80}$/i.test(before) || /^[^,.;]{0,60}(?: (?:on|in|from|as of|at|around)(?: or about)?(?: the (?:end|close)(?: of business)?(?: of| on)?)?,?)? $/.test(before));
  });
  if (own) return own;
  if (Number.isFinite(published) && /\beffective immediately\b|\bimmediate effect\b|\beffective (?:as of |on )?(?:that|such|the same) date\b/i.test(sentence)) return { text: shortDay(published), first: published, last: published, day: true };
  // "Effective August 3, 2026, Jane Doe will join": the day comes first.
  const before = sentence.slice(0, start);
  return datesIn(before).reverse().find((d) => /\beffective(?: as of| on)? $/i.test(before.slice(0, d.index)) || /^,? effective (?:with|upon) $/.test(before.slice(d.end))) ?? null;
}

// ---------- Who comes and who goes ----------
const NAMES = '(?:[Aa]ppoint(?:ed|s|ment of)|[Ee]lect(?:ed|s|ion of)|[Nn]am(?:ed|es|ing)|[Dd]esignated|[Pp]romot(?:ed|es|ion of)|[Hh]ired)';
const LEAVE = '(?:resign(?:s|ed|ing|ation)?|retir(?:es?|ed|ing|ement)|step(?:s|ped|ping)? (?:down|aside)|depart(?:s|ed|ing|ure)?|(?<!medical |temporary |family |parental |of )leave|leaves|leaving|left|ceas(?:es?|ed|ing)|transition(?:s|ed|ing)?|no longer|separation|terminated|removed|dismissed|ousted|died|pass(?:ed|es|ing) away|death|passing)\\b';
const PAST = /^(?:resigned|retired|stepped|departed|left|ceased|transitioned|terminated|removed|dismissed|ousted|died|passed)/;
const DOES = '(?:,? who)? (?:will|is to|to|would|shall|has agreed to|has|had)';
const ASIDE = '(?:, (?:(?!\\bthat\\b)[^.;]){1,120}?,)?';
interface Move { name: string | null; verb: string; sentence: string; start: number; end: number; when: When | null; interim: boolean }
interface Reader { sentences: string[]; published: number; own: string[] }
const plainName = (s: string) => s.replace(/ \([^)]*\)| [“"][^”"]*[”"]/g, '').replace(/’s$/, '').replaceAll(DOT, '.');
/** Tells the one who leaves from the one who comes. */
export const surname = (name: string) => name.replace(/,? [JS]r\.$/, '').split(' ').at(-1)!;
const isOwn = (name: string, r: Reader) => r.own.some((n) => [n, coreName(n)].some((x) => x.length > 2 && (x.includes(name.toLowerCase()) || name.toLowerCase().startsWith(x))));
/** People named in a piece of text. A company has a capital letter too, and it is told something or ends in "Inc." */
const peopleIn = (text: string, r: Reader) => [...text.matchAll(new RegExp(`(?<![\\p{L}’])${PERSON}`, 'gu'))]
  .filter((m) => !new RegExp(`^,? (?:${LEGAL_FORM})\\b`).test(text.slice(m.index + m[0].length)) && !/\b(?:notified|informed|told|advised|by|of the) $/.test(text.slice(0, m.index)))
  .map((m) => plainName(m[0])).filter((n) => !isOwn(n, r));

/** The office itself, or in a loose search any words that end in one: the head of a unit has its name before or after the title. */
const LOOSE = '(?:[\\p{L}\\d’&․, ◇◆–-]{0,90}? )?◆(?! at \\p{Lu})';
const EXACT = '(?:(?:[Tt]he|[Ii]ts|[Oo]ur) )?(?:Interim )?◆';
/** Somebody takes the office. */
function arrival(r: Reader, office: string, loose: boolean): Move | null {
  const job = loose ? LOOSE : EXACT;
  const forms = [
    `${NAMES} (?:(?:the|its|our)(?: [\\p{L}’◇-]+){0,8}, )?(${PERSON})([^.;]{0,200}?)\\b(?:as|to (?:be|become)|(?:role|position|office) of) (${job})`,
    `${NAMES} (${PERSON})((?:, (?:age )?\\d+,)?) (${EXACT})`,
    `(${PERSON})(${ASIDE})(?:${DOES} (?:succeed|replace)|,? succeeds|,? succeeded) (?:(?!\\bwho\\b)[^.;]){0,80}? as (${job})`,
    `(${PERSON})(${ASIDE})(?:${DOES} (?:also )?(?:become|serve as|act as|be|assumed? the (?:role|position|office|duties) of|begin (?:employment )?as|take over as|join(?:ed)? [^.;]{0,60}?\\bas|be (?:appointed|elected|named)(?: as| to serve as)?)|(?: becomes| became| begins (?:employment )?as| assumes the (?:role|position) of| joins [^.;]{0,60}?\\bas)) (${job})`,
    `(${PERSON})(${ASIDE}) (?:was|has been|had been|is being) (?:also )?(?:appointed|named|elected|promoted|designated)(?: (?:as|to serve as|to be|to the (?:role|position|office) of))? (${job})`,
    `(${PERSON}’s|[Hh]is|[Hh]er)() (?:appointment|election|promotion|transition) (?:as|to (?:the (?:role|position|office) of)?) ?(${job})`,
  ].map((f) => new RegExp(f, 'gu'));
  for (const sentence of r.sentences) {
    const text = signed(withoutOthers(sentence), office);
    if (!text.includes('◆')) continue;
    for (const form of forms) for (const m of text.matchAll(form)) {
      const [whole, who, between, title] = m;
      const end = m.index + whole.length;
      // Who leaves in between is somebody else's story, and "will serve as Chief Executive Officer until" is one who goes.
      if (new RegExp(LEAVE).test(between + title) || /\b(?:[Cc]ommittee to|search)\b/.test(between) || /^[^.;]{0,30}\b(?:until|through)\b/.test(text.slice(end).replace(/\beffective\b.*/, ''))) continue;
      const name = /^(?:his|her)$/i.test(who) ? peopleIn(text.slice(0, m.index), r).at(-1) ?? null : plainName(who);
      if (name && isOwn(name, r)) continue;
      if (name && [...between.matchAll(new RegExp(`\\b(?:and|that|while) (${PERSON})`, 'gu'))].some((p) => surname(plainName(p[1])) !== surname(name))) continue;
      // Somebody who has the office already does not take it.
      if (name && !loose && new RegExp(`${escaped(surname(name))}(?:, [JS]r․)?,? (?:age \\d+, )?(?:who (?:is|serves as|currently serves as) |currently |presently |already |(?<=, ))+${ITS}(?<![Ii]nterim |[Aa]cting )◆[^.;]{0,120}?,? (?:as|to serve as)\\b`, 'u').test(signed(sentence, office))) continue;
      const when = whenOf(text, m.index, end, r.published);
      // An old appointment told again.
      if (when && Number.isFinite(r.published) && when.last < r.published - 200 * DAY) continue;
      return { name, verb: whole, sentence: text, start: m.index, end, when, interim: /Interim ◆/.test(title) || /^[^.;]{0,60}\binterim basis/.test(text.slice(end)) };
    }
  }
  return null;
}
/** Whoever has the office gives it up. */
function departure(r: Reader, office: string, loose: boolean): Move | null {
  const job = loose ? LOOSE : EXACT;
  const NOT_BOARD = '(?!\\w* (?:from|off) (?:[\\p{L}’]+ ){0,3}Board\\b)';
  const forms = [
    `(${LEAVE})((?:(?!\\b(?:appoint|elect|named|succe|becom|promot|continu|remain)|\\bto (?:the|an?) (?:new )?(?:role|position)|\\b(?:from|off) (?:[\\p{L}’]+ ){0,3}Board\\b|\\bthat ${PERSON})[^.;]){0,100}?)\\b(?:as|be|being|(?:role|position|office|roles|positions) of) ${job}`,
    `\\b(retirement|resignation|departure|death|passing|removal|dismissal)( of )(?:[Tt]he|[Ii]ts|[Oo]ur) ◆(?:, ${PERSON}|(?=[,.]| (?:effective|on|in)))`,
    `(?:(${PERSON}), (?!(?:${LEGAL_FORM})\\b)|(?:^|, |[Tt]hat |[Uu]pon )(?=[Tt]he |[Ii]ts |[Oo]ur ))${job}(?:, (${PERSON}),)?((?:(?!◇|◆|\\bthat (?!(?:he|she|M[rs]+․)(?= )))[^.;]){0,140}?)\\b(${LEAVE})${NOT_BOARD}`,
  ].map((f) => new RegExp(f, 'gu'));
  for (const sentence of r.sentences) {
    const text = signed(withoutOthers(sentence), office);
    if (!text.includes('◆')) continue;
    for (const [i, form] of forms.entries()) for (const m of text.matchAll(form)) {
      const end = m.index + m[0].length;
      const verb = i < 2 ? m[1] : m[4];
      const named = i === 0 ? new RegExp(`^(?: of| the employment of)? (${PERSON})`, 'u').exec(m[2])?.[1] : i === 1 ? new RegExp(`◆, (${PERSON})`, 'u').exec(m[0])?.[1] : m[1] ?? m[2];
      const name = (named && !isOwn(plainName(named), r) ? plainName(named) : null) ?? (i === 1 ? null : peopleIn(text.slice(0, end - (i ? verb.length : m[0].length)), r).at(-1) ?? null);
      // "Ann Poe, the Chief Executive Officer, said that Mr. Roe will retire" is about Mr. Roe.
      const meant = i === 2 && /\bthat M[rs]+․ ([\p{L}’-]+)/u.exec(m[3])?.[1];
      if (meant && (!name || surname(name) !== meant)) continue;
      const when = whenOf(text, m.index, end, r.published);
      // Words about leaving in general need somebody or a day.
      if (!name && !when && !/\b(?:his|her|he|she)\b/i.test(text) && !PAST.test(verb)) continue;
      return { name, verb, sentence: text, start: i < 2 ? m.index : end - verb.length, end, when, interim: false };
    }
  }
  return null;
}
const LEFT_AS: Array<[RegExp, Leadership['left']]> = [[/^(?:died|pass|death)/, 'has died'], [/^(?:terminated|dismiss|oust)/, 'was dismissed'], [/^remov/, 'was removed'], [/^resign/, 'resigned'], [/^retir/, 'retired'], [/^step/, 'stepped down']];
/** Somebody is dismissed. A plan is terminated too, and that is about pay. */
const DISMISSED = new RegExp(`\\b(?<!\\b(?:be|is|are) )(?:terminated|removed|dismissed|ousted) (?:(?!\\b(?:plan|agreement|award|program)\\b)[^.;]){0,60}?\\b(?:from|as) (?!of\\b)|\\bterminated (?:the )?(?:${PERSON}’s |his |her )?employment\\b|\\bemployment (?:was|has been) terminated\\b`, 'u');
const ASKED = /\b(?:resign|step(?:ped)? down|le(?:ave|ft))\w*[^,.;]{0,60} at the request of the (?:Board|Company)\b|\b(?:asked|required) (?:him |her |[^,.;]{0,40} )?to (?:resign|leave|step down)\b/;

/** From the filing's own words about this person. A reason comes before a day, and a day before a plan. */
function howOf(go: Move | null, r: Reader, when: When | null): Pick<Leadership, 'how' | 'conduct'> {
  // "is not due to any disagreement" gives no reason.
  const said = go ? go.sentence.replace(/\bnot\b[^,.;]{0,60}\b(?:due|relat|result|because|involv)[^.;]*/gi, '') : '';
  const conduct = !!go && CONDUCT.test(said);
  if (go && (conduct || DISMISSED.test(said) || ASKED.test(said))) return { how: 'forced', conduct };
  if (go && /^(?:died|pass|death)/.test(go.verb)) return { how: 'sudden', conduct };
  if (/succession (?:plan|process)|planned (?:retirement|transition|succession|departure)|orderly transition/i.test(r.sentences.join(' '))) return { how: 'planned', conduct };
  // A successor who starts at once says nothing about how the last one left.
  if (go && /^[^;]*\b(?:immediately|immediate effect|unexpectedly)\b/i.test(said.slice(go.start)) && !new RegExp(`${NAMES}[^.;]{0,160}\\bimmediate`, 'u').test(said.slice(go.start))) return { how: 'sudden', conduct };
  return { how: (go && !PAST.test(go.verb) && /\b(?:plans?|inten(?:ds?|t|tion)|decision|decided|will|is|was) (?:to )?(?:retir|resign|leave|step down)/i.test(said)) || (when !== null && Number.isFinite(r.published) && when.last - r.published >= 30 * DAY) ? 'planned' : null, conduct };
}

const BOARD = /\b(?:as an?|as a new|an?) (?:[\w-]+ ){0,3}[Dd]irector\b|\bas (?:[Ll]ead |[Ii]ndependent |[Pp]residing )+[Dd]irector\b|\bmembers? of (?:the|its|our)(?: Company’s)? Board|\bmembers? of (?:both )?(?:the|its) [^.;]{0,80}Committee|\b(?:to|on|from) (?:the|its) [^.;]{0,80}Committees? of the Board|size of (?:the|its) Board|to the (?:[\w&.․’-]+ ){0,3}Board|from (?:the|its|our) (?:Company’s )?Board|serve on (?:the|its) Board|to (?:the|its) (?:[\w,&-]+ ){1,6}Committee\b|resulting vacancy|number of directors|elected a [Dd]irector|not (?:to )?(?:stand|be nominated)/;
const BOARD_MOVE = /appoint|elect(?! to\b)|resign|retir|step(?:s|ped|ping)? down|stand for|\bstand\b|pass(?:ed|ing) away|died|nominat|increas/;

/** "Ann Poe, Executive Vice President, North, will retire" or "Mr. Roe will retire from his position as Chairman of North": the words after the name, or after "as". */
function officeOf(sentence: string, name: string): string | null {
  const title = '((?:(?!(?:Inc|Corp|LLC)\\b)\\p{Lu}[\\p{L}’․&-]*)(?:(?:,? (?:and|&|of) |, | )(?!(?:He|She|Mr|Ms|Effective)\\b)\\p{Lu}[\\p{L}’․&-]*){0,9})';
  const text = sentence.slice(Math.max(0, sentence.indexOf(surname(name))));
  const said = new RegExp(`^[^ ,]+(?:, \\d+)?, (?:(?:the|its|our)(?: Company’s)? |the Company’s )?${title}`, 'u').exec(text)?.[1] ?? new RegExp(`\\b(?:as|positions? of|roles? of) (?:(?:the|its|an?)(?: Company’s)? )?${title}`, 'u').exec(text)?.[1];
  const office = said?.replaceAll(DOT, '.').replace(/,$|(?<!\p{Lu})\.$/u, '').replace(new RegExp(`,? (?:${MONTH})$`), '');
  return office && new RegExp(TITLE, 'u').test(office) ? office : null;
}

export function readLeadership(said: string | undefined, { name = '', legalName = '', published = '' }: { name?: string; legalName?: string; published?: string } = {}): Leadership {
  if (!said) return { kind: 'unread', ...NOTHING };
  const at = Date.parse(published);
  const all = normal(said, name, legalName).split(/(?<=[.!?][”"]?)\s+(?=[\p{Lu}“"])|(?<=;) /u);
  const r: Reader = { sentences: all.filter((s) => !isHypothetical(s)), published: at, own: [name, legalName].filter(Boolean).map((n) => n.toLowerCase()) };
  const text = r.sentences.map(withoutOthers).join(' ');
  const people = [...new Set(peopleIn(signed(all.join(' '), MANAGER), r))];
  const about = (kind: FactKind, come: Move | null, leaver: Move | null): Leadership => {
    // One person in both places changes jobs, and nobody leaves.
    const go = come?.name && leaver?.name && surname(come.name) === surname(leaver.name) ? null : leaver;
    // "will serve upon Mr. Roe’s retirement": then his last day is the day.
    // Neither is one needed when the last one has already gone.
    const gone = go?.when && Number.isFinite(at) && go.when.last <= at ? go.when : null;
    const when = come ? come.when ?? gone ?? (/^[^.;]{0,30}\bupon\b[^.;]{0,60}\b(?:retirement|departure|resignation)/.test(come.sentence.slice(come.end)) ? go?.when ?? null : null) : go?.when ?? null;
    const done = !!go && PAST.test(go.verb) && !/\b(?:be|to be|deemed to have) $/.test(go.sentence.slice(0, go.start));
    return { kind, ...howOf(go, r, when), successor: come?.name ? { name: come.name, interim: come.interim } : null, arrives: !!come, left: go && (LEFT_AS.find(([re]) => re.test(go.verb))?.[1] ?? 'left'), done, holder: go?.name ?? null, office: go?.name ? officeOf(all.find((s) => s.includes(surname(go.name!))) ?? '', go.name) : null, people, away: false, when, effect: when?.last ?? null, starts: come?.when ?? null,
      // "Following the appointment of": he has the job by then.
      pending: when === null && (come ? !/\b[Ff]ollowing (?:the|his|her)? ?$/.test(come.sentence.slice(0, come.start)) && !/\b(?:was|has been|have been|appointed|elected|named|became|succeeded)\b/.test(come.verb) || /\bDate\b/.test(come.sentence.slice(come.end)) : !done) };
  };
  for (const [kind, office] of [['ceo', CHIEF_EXECUTIVE], ['cfo', CHIEF_FINANCIAL], ['finance_role', ACCOUNTING], ['executive', MANAGER]] as const) {
    const loose = kind === 'finance_role' || kind === 'executive';
    const title = loose ? office : `${office}${ENDS}`;
    if (!loose && /◆[^.;]{0,100}\b(?:(?:medical|temporary) leave|leave of absence)\b/.test(signed(text, title))) return { kind, ...NOTHING, away: true };
    const [come, go] = [arrival(r, title, loose), departure(r, title, loose)];
    if (come || go) return about(kind, come, go);
  }
  // "Mr. Roe’s separation from the Company": the office is not named, but he worked there.
  for (const raw of r.sentences) {
    const sentence = signed(raw, MANAGER);
    const m = new RegExp(`\\b(${LEAVE})(?: from)?(?: all (?:\\w+ )?positions (?:with|at))? the (?:Company|Corporation|Firm)(?!’)`, 'u').exec(sentence);
    const near = m && peopleIn(sentence.slice(0, m.index), r).at(-1);
    const who = near && (peopleIn(sentence.slice(0, m.index), r).find((n) => surname(n) === surname(near)) ?? near);
    if (who) { const end = m!.index + m[0].length; return about('executive', null, { name: who, verb: m[1], sentence, start: m.index, end, when: whenOf(sentence, m.index, end, at), interim: false }); }
  }
  if (r.sentences.some((s) => { const t = withoutOthers(s); return BOARD.test(t) && BOARD_MOVE.test(t); })) return { kind: 'board', ...NOTHING, people };
  return { kind: PAY.test(said) ? 'pay' : 'unread', ...NOTHING, people };
}
export const leadershipKind = (said: string | undefined, name = '', legalName = ''): FactKind => readLeadership(said, { name, legalName }).kind;
