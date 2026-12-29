import { coreName, escaped } from '@/lib/agents/text';
import { DAY } from './words';
import type { FactKind } from './brief-copy';

/** Which office a leadership filing speaks of. What happened is told by the filing's own sentence, except in one simple clause that leaves no doubt. */
export interface Leadership { kind: FactKind; /** Name, verb and office stand side by side. */ sure: { name: string; does: 'comes' | 'goes'; /** The day right behind the office. */ date: string | null } | null }

const MONTH = 'January|February|March|April|May|June|July|August|September|October|November|December';
const CEO = String.raw`(?:chief executive(?: officer)?\b|\bCEO\b|principal executive officer)`;
const CFO = String.raw`(?:chief financial(?: officer)?\b|\bCFO\b|principal financial officer|chief financial and)`;
/** Somebody advises the chief executive or reports to one. */
const BESIDE = new RegExp(String.raw`\b(?:advis[eo]rs?|assistant|counsel(?:or)?|chief of staff|report(?:s|ing)?|office) (?:to|of) (?:the |its |our )?(?:[\w’']+ ){0,3}?(?:${CEO}|${CFO})|\breport(?:s|ing) to [^.;]{0,60}?(?:${CEO}|${CFO})`, 'gi');
const CHANGE = /resign|retir|step(?:s|ped|ping)? (?:down|aside)|depart|appoint|\belect(?:ed|ion)\b|\bnamed\b(?! executive)|promot|terminat|remov|dismiss|succe(?:ed|ssor)|pass(?:ed|es|ing)? away|died|death|transition|\bleav(?:e|es|ing)\b|\bjoin|\bbecome|\bcease|\bassum|\bserve\b|\binterim\b|\bseparat/i;
const PAY = /salary|bonus|award|compensation|incentive|severance|equity|\bPSUs?\b|vest(?:ed|ing)?\b|forfeit|support for|stock (?:option|unit)|\bgrant|employment agreement/i;
/** What would happen, and a plan that ends, moves nobody. */
const WOULD = /^(?:Further, |In addition, )?(?:If|Upon|In the event)\b(?!.*\b20\d\d\b)|\bterminated the \d{4}\b|\bwill be treated as\b/;
const PAY_PLAN = /\bapproved (?:the|an?) [^.;]{0,40}\b(?:Severance|Compensation|Incentive|Bonus|Equity|Stock)\b[^.;]{0,20}\bPlan\b/;
/** Names in which nobody moves. */
const TERMS = /\b(?:Compensation|Human Capital|Management Development)\b[\w, ]{0,60}\bCommittee\b|\b(?:Retirement|Separation|Transition|Severance|Appointment|Employment) (?:Plan|Agreement|Date|Benefits?|Policy)\b/g;
const TITLES = String.raw`(?:(?:the |its |our )?(?:Company[’']s )?(?:new |next )?(?:(?:(?:Executive|Senior) )*(?:Vice )?(?:President|Chair(?:man|woman)?)(?: of the Board)?(?:,? and |, )?)*)`;
const NAME = String.raw`((?:(?:Mr|Ms|Mrs|Dr)\. )?(?:\p{Lu}\. )?\p{Lu}[\p{L}’'-]+(?: \p{Lu}\.)*(?: \(\p{L}+\))?(?: \p{Lu}[\p{L}’'-]+){1,2}(?:,? (?:Jr|Sr|II|III)\.?)?)(?:, (?:age )?\d\d,)?`;

/** An office with or without capitals, where names around it need theirs. */
const written = (office: string) => office.replace(/\b[a-z](?=[a-z]{4})/g, (c) => `[${c.toUpperCase()}${c}]`);

/** `own`: the company's names. An office in another company, or in one part of this one, is not its top office. */
function reads(said: string, own: Array<string | undefined>) {
  const mine = own.flatMap((n) => (n ? escaped(coreName(n)).replace(/[’']/g, '[’\']') : [])).filter(Boolean).join('|') || '$^';
  // "Acme International" is a part of Acme, unless that is its own name.
  const region = ['U\\.S', 'US', 'International', 'North America', 'Americas', 'Europe', 'Asia'].filter((w) => !own.some((n) => n?.includes(w.replace('\\', '')))).join('|') || '$^';
  // "Its chief executive, John Roe" is a person, "as chief executive, Lakes Division" is a part.
  const elsewhere = new RegExp(String.raw`(?<!\b(?:[Ii]ts|[Tt]he|[Oo]ur|Company[’']s) (?:[\p{L},]+ ){0,4}?(?=(?:${written(CEO)}|${written(CFO)}),))(?:${written(CEO)}|${written(CFO)})(?: (?:of|at|for) |(?:\s?[—–]\s?|, )(?![^,;.]{0,60}\b(?:will|has|was|resigned|informed|notified)\b))(?:[Tt]he )?(?!(?:[Tt]he )?(?:${mine})(?![\p{L}\d])(?! (?:${region})\b)|Company|Corporation|Firm|Registrant|Executive|Senior|President|Chair|Chief|Vice|Inc|a member|Global Chair|Mr|Ms|Dr|and\b|effective)(?:\p{Lu}[\p{L}\d&.’'-]*)`, 'gu');
  const division = /\bas (?:the |its )?(?:\p{Lu}\p{L}+ ){1,3}(?:CEO|CFO)\b/gu;
  // "Chief Executive Officer, Americas", "CEO Europe": one region's head.
  const ofRegion = new RegExp(String.raw`(?:${written(CEO)}|${written(CFO)}),? (?:of )?(?:the )?(?:${['Americas', 'EMEA', 'APAC', 'Europe', 'Asia(?: Pacific)?', 'North America', 'Latin America', 'International'].filter((w) => !own.some((n) => n?.includes(w.split('(')[0]))).join('|') || '$^'})\b`, 'g');
  const text = said.replace(BESIDE, ' ').replace(ofRegion, ' ').replace(elsewhere, ' ').replace(division, (t) => (/\b(?:Interim|Acting|President|Vice|Company|New)\b/.test(t) ? t : ' '));
  const has = (office: string) => new RegExp(office, 'i').test(text.replace(/\b(?:deputy|former|retired) (?:(?:president|chair\w*) and )?(?:chief|C[EF]O)/gi, ' '));
  const clause = (office: string): Leadership['sure'] => {
    if (/\b(?:interim|acting|deputy|if|subject to|designate|leave of absence|medical leave)\b/i.test(said)) return null;
    const end = String.raw`(?: of (?:the Company|the Corporation|(?:the |The )?(?:${mine})[^,.;]{0,25}))?(?=[,.;]| effective| and\b|$)(?:,? effective (?:as of |on )?((?:${MONTH}) \d{1,2}, 20\d\d))?`;
    const at = `${TITLES}${written(office)}${end}`;
    const forms: Array<[string, 'comes' | 'goes']> = [
      [String.raw`\b(?:appointed|elected|named) ${NAME}(?: (?:as|to serve as|to be))? ${at}`, 'comes'], [String.raw`\bappointment of ${NAME} as ${at}`, 'comes'], [String.raw`${NAME} (?:has been|was) (?:appointed|elected|named)(?: (?:as|to serve as|to be))? ${at}`, 'comes'],
      [String.raw`${NAME} (?:will |plans to |intends to )?(?:resign(?:ed|s)?|retire[sd]?|step(?:s|ped)? down)(?: from (?:his|her|the|their) (?:role|position))? as ${at}`, 'goes'],
    ];
    for (const [form, does] of forms) {
      const m = new RegExp(form, 'u').exec(said);
      if (m && !/\b(?:Executive|Senior|Vice|President|Chief|Chair\w*|Interim|Officer)\b/.test(m[1]) && !/^(?:The|Company|Board|Mr|Ms|Inc|On|In)\b(?!\.)/.test(m[1])) return { name: m[1].replace(/^(?:Mr|Ms|Mrs)\. /, ''), does, date: m[2] ? new Date(`${m[2]} UTC`).toISOString().slice(0, 10) : null };
    }
    return null;
  };
  return { has, clause };
}
export function readLeadership(said: string | undefined, own: Array<string | undefined> = []): Leadership {
  if (!said) return { kind: 'unread', sure: null };
  const { has, clause } = reads(said, own);
  const plain = said.replace(TERMS, ' ');
  const self = said.replace(BESIDE, ' ');
  if (PAY.test(said) && (!CHANGE.test(plain) || WOULD.test(said))) return { kind: 'pay', sure: null };
  if (has(CEO)) return { kind: 'ceo', sure: clause(CEO) };
  if (has(CFO)) return { kind: 'cfo', sure: clause(CFO) };
  if (PAY_PLAN.test(said)) return { kind: 'pay', sure: null };
  if (/\b(?:chief accounting officer|principal accounting officer|controller)\b/i.test(said) && !/\bchief (?!accounting)\w+ officer|president of/i.test(self)) return { kind: 'finance_role', sure: null };
  if (/\bchief (?:[\w&,-]+ ){1,6}?officer\b|\bpresident\b|general counsel|\bCEO\b|executive (?:officer|chair)/i.test(said) && !/\bas an? (?:[\w-]+ ){0,3}director\b|\belected\b[^.]*\bto the Board\b/i.test(said)) return { kind: 'executive', sure: null };
  return { kind: /\bdirectors?\b|\bBoard\b/i.test(said) ? 'board' : 'unread', sure: null };
}
export const leadershipKind = (said: string | undefined, ...own: Array<string | undefined>): FactKind => readLeadership(said, own).kind;
/** A certain change leads a page while its day is ahead or just past. */
export const isRecent = (published: string, date: string | null, now: number) => (now - Date.parse(date ?? published)) / DAY <= (date ? 60 : 90);
