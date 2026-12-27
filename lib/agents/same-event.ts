import { plain } from './text';

/**
 * Tells whether two headlines report one event.
 * Counting shared words fails both ways. Two papers rarely choose the same words for one event: "Judge bans Meta glasses",
 * "Dutch court orders Meta to halt sales". And one press office uses the same words for two events: "names former Nike executive
 * as marketing chief", "names former Target executive as supply chain chief". So words that mean the same count as one, and what
 * decides is the particulars: who else, where and how much.
 */

/** Words that papers use for the same thing. Written as word beginnings; the first is only a label. */
const SAME_MEANING: Record<string, string> = {
  ban: 'ban(?:s|ned|ning)?|halt\\w*|block(?:s|ed|ing)?|prohibit\\w*|bar(?:s|red)|forbid\\w*|suspend\\w*|suspension',
  court: 'court\\w*|judges?|tribunal|ruling|rules|ruled|magistrate|jury',
  sue: 'su(?:es?|ed|ing)|lawsuits?|litigation|legal action|complaint',
  fine: 'fin(?:es|ed)|penalt\\w+|penali[sz]\\w+',
  probe: 'prob(?:es?|ed|ing)|investigat\\w+|inquir\\w+|enquir\\w+|summon\\w*',
  jobcuts: 'lay(?:s|ing)?-?offs?|laid|redundanc\\w+|job (?:cuts|losses)|downsiz\\w+',
  staff: 'staff\\w*|workers?|employees?|workforce|jobs?|roles?|positions|headcount|baristas?|consultants?',
  cut: 'cut(?:s|ting)?|trim(?:s|med|ming)?|lower(?:s|ed|ing)?|reduc\\w+|slash\\w*|scal(?:es?|ed|ing) back|curb(?:s|ed|ing)?|crack(?:s|ed|ing)? down|crackdown|clamp\\w*|rein(?:s|ed|ing)? in|tighten\\w*',
  buy: 'buy(?:s|ing|out)?|bought|acqui\\w+|purchas\\w+|takeover|takes over|snap(?:s|ped) up|swoop\\w*',
  merge: 'merg\\w+|tie-?up|combin(?:es?|ed|ing|ation)|alliance|joint venture|partner\\w*|team(?:s|ed|ing)? up|collaborat\\w+',
  approve: 'approv\\w+|clear(?:s|ed|ance)|permit(?:s|ted)?|green-?light\\w*|green light|go-ahead|authori[sz]\\w+|sanction(?:s|ed)|nod|takes? fid|investment decision',
  agree: 'agree\\w*|deals?|pacts?|accord|settl\\w+|contract\\w*|treaty|sign(?:s|ed)?',
  recall: 'recall\\w*|pull(?:s|ed) from (?:sale|shelves)',
  breach: 'breach\\w*|hack\\w*|cyber-?attacks?|leaked|stolen data|data theft|ransomware|expos(?:es?|ed)',
  rise: 'ris(?:es?|ing|en)|rose|jump\\w*|soar\\w*|surg\\w+|climb\\w*|increas\\w+|gr(?:ow\\w*|ew)|up|higher|rall(?:y|ies|ied)|hik(?:es?|ed)',
  fall: 'fall\\w*|fell|drop\\w*|declin\\w+|slump\\w*|plung\\w+|tumbl\\w+|sink\\w*|sank|slid\\w*|collaps\\w+|shrink\\w*|shr[au]nk',
  close: 'clos(?:es?|ed|ing|ures?)|shut\\w*|wind(?:s|ing)? down',
  open: 'open(?:s|ed|ing|ings)|launch\\w*|unveil\\w*|introduc\\w+|debut\\w*|roll(?:s|ed|ing)? out|rollout|releas\\w+',
  appoint: 'appoint\\w*|names|named|hir(?:es|ed)|taps|tapped|picks?|elevat\\w+|promot\\w+|recruits?|poach\\w*',
  leave: 'resign\\w*|step(?:s|ped|ping) down|depart\\w*|exits?|quits?|leav(?:es|ing)|oust\\w*|retir\\w+|succe(?:ed|ss)\\w+|replac\\w+',
  boss: 'ceo|chief executive|boss|chief|head|president|executives?|officer|director',
  strike: 'strik(?:es?|ing)|walk-?outs?|walk(?:s|ed)? out|picket\\w*|stoppages?|industrial action',
  union: 'union\\w*|collective|bargaining',
  warn: 'warn\\w*|caution\\w*|alert\\w*|flag(?:s|ged)?',
  results: 'results|earnings|profits?|quarter\\w*|revenues?|income|loss(?:es)?',
  forecast: 'forecasts?|guidance|outlook|goals?|targets?|expect\\w*|predict\\w*',
  build: 'build(?:s|ing)?|built|construct\\w*|plants?|factor(?:y|ies)|fabs?|facilit(?:y|ies)|sites?',
  invest: 'invest\\w*|spend(?:s|ing)?|pour(?:s|ed|ing)? \\S+ into|funding|billions?',
  delay: 'delay\\w*|postpon\\w+|push(?:es|ed) back|late|setbacks?',
  price: 'pric(?:es?|ing|ey)|cost\\w*|fees?|charg(?:es?|ed|ing)|dearer|expensive',
  customer: 'customers?|passengers?|travell?ers?|shoppers?|consumers?|clients?|users?',
  tariff: 'tariffs?|dut(?:y|ies)|lev(?:y|ies)|import tax\\w*',
  rate: 'interest rates?|rates?|borrowing costs|basis points',
  tax: 'tax(?:es)?|evasion|customs',
  car: 'cars?|vehicles?|suvs?|trucks?|automakers?|carmakers?|autos?',
  jet: 'jets?|aircraft|planes?|airliners?|widebod\\w+|dreamliners?',
  driverless: 'driverless|robotaxis?|autonomous|self-driving|cybercabs?',
  chip: 'chips?|semiconductors?|chipmak\\w+|dram|memory',
};
const MEANINGS = Object.entries(SAME_MEANING).map(([label, words]) => [label, new RegExp(`(?<![\\p{L}\\p{N}])(?:${words})(?![\\p{L}\\p{N}])`, 'gu')] as const);

/** A people and its country, or its capital used for its government. */
const PLACES: Record<string, string> = Object.fromEntries(Object.entries({
  usa: 'us u.s american americans america washington', uk: 'british britain england london', netherlands: 'dutch hague amsterdam', germany: 'german germans berlin', france: 'french paris',
  china: 'chinese beijing', india: 'indian delhi', japan: 'japanese tokyo', korea: 'korean seoul', spain: 'spanish madrid', italy: 'italian rome', switzerland: 'swiss',
  sweden: 'swedish stockholm', canada: 'canadian canadians ottawa', mexico: 'mexican', brazil: 'brazilian', australia: 'australian canberra', nigeria: 'nigerian', ireland: 'irish dublin',
  eu: 'european europe brussels', poland: 'polish warsaw', russia: 'russian moscow', taiwan: 'taiwanese taipei', thailand: 'thai bangkok', turkey: 'turkish ankara', denmark: 'danish copenhagen',
  norway: 'norwegian oslo', belgium: 'belgian', austria: 'austrian vienna', vietnam: 'vietnamese hanoi', indonesia: 'indonesian jakarta',
}).flatMap(([place, others]) => [[place, place], ...others.split(' ').map((o) => [o, place])]));

/**
 * What happened. Two reports of one kind about one company within days are nearly always one event, however differently they put it,
 * unless their particulars clash. Tried in this order; a title that fits none has no kind.
 */
const KINDS: ReadonlyArray<readonly [string, RegExp]> = ([
  ['recall', 'recall(?:s|ed|ing)?'],
  ['breach', '(?:data|security|privacy) breach\\w*|cyber-?(?:security )?(?:incident|breach)\\w*|ransom demand|hack(?:s|ed|ers|ing)?|cyber-?attack\\w*|ransomware|data .{0,20}exposed|exposed .{0,20}data'],
  ['strike', 'strik(?:es?|ing) (?!deal|a deal|pact)|walk-?outs?|picket\\w*|(?:labou?r|union|first|national|collective) (?:contract|pact|deal|agreement)|baristas .*contract|workers .*\\bdeal'],
  ['jobcuts', 'lay(?:s|ing)?[ -]?offs?|laid off|redundanc\\w+|(?:cut|cuts|cutting|slash\\w*|axe\\w*|eliminat\\w+|shed\\w*) .{0,30}\\b(?:jobs|roles|positions|staff|workers|employees|consultants|workforce|headcount)|(?:job|staff|headcount) (?:cuts?|losses|reductions?)|pink slips|jobs to go|voluntary .{0,10}buyouts?|worker buyouts?|(?:employee|staff) buyouts?|[\\d,]{3,}-job'],
  ['leader', '(?:c-suite|senior leadership|leadership) (?:executives|appointments?|changes|shake-?up|reshuffle)|(?:next|new|interim) (?:ceo|chief executive|boss)|(?:names?|appoints?|picks?|taps?) .{0,40}\\b(?:ceo|chief executive|to (?:lead|succeed))|succeeds? .{0,30}as (?:ceo|chief)|(?:ceo|chief executive) .{0,30}(?:steps? down|resign\\w*|to (?:leave|retire|go|exit))'],
  ['refusal', '(?:declin\\w+|refus\\w+|fail\\w*) to (?:approve|clear|back)|reject\\w*|den(?:y|ies|ied)'],
  ['delay', 'delay\\w*|postpon\\w+'],
  ['order', '(?:orders?|bags|deal|buys?) .{0,40}(?:jets|aircraft|planes|trains|vessels|ships|helicopters)|-plane .{0,20}deal'],
  ['approval', 'approv\\w+|clear(?:s|ed|ance)'],
  ['fine', '(?<!is |are |just )(?:fines|fined)|penalt(?:y|ies)|\\$[\\d.]+ ?\\w* fine'],
  ['taxprobe', 'tax (?:evasion|probe|agency|fraud|raid)'],
  ['lawsuit', 'su(?:es|ed|ing)|lawsuits?|class action|in court over|back to court|legal action|mislead investors'],
  ['probe', '(?:opens?|launch\\w*|under|faces|widens) .{0,20}(?:prob\\w+|investigat\\w+|inquiry)|probes|investigates'],
  ['results', '(?:quarterly|q[1-4]|full-year|annual|second-quarter|first-quarter|third-quarter|fourth-quarter) .{0,24}(?:results|earnings|profits?|loss|revenue|outlook|sales)|earnings|(?:profit|sales|revenue) (?:rises|falls|jumps|drops|beats|misses|outlook|forecast|guidance|warning)|(?:raises|lifts|cuts|lowers|narrows|trims) .{0,24}(?:outlook|guidance|forecast)|street view|(?:tops?|beats?|misses?) .{0,20}(?:estimates|expectations)|revenue beats|(?:strong|weak|solid|record|mixed) quarter|revenues? (?:boosted|rose|climbs?|grows?|grew)|forecasts .{0,20}(?:profit|sales|revenue)|outlook disappoints'],
  ['closures', '(?:shut\\w*|clos(?:e|es|ing|ures?|ings)) .{0,50}(?:stores?|plants?|factor(?:y|ies)|branches|facility|hub|cafes?|offices?)|(?:store|plant|factory|branch|cafe) clos(?:ures?|ings?)'],
  ['trial', 'phase (?:[123]|i{1,3})\\b|late-stage|topline|(?:main|primary) (?:goal|endpoint)'],
  ['hours', '(?<!after[- ])hours|open on|closed on'],
].map(([kind, words]) => [kind, new RegExp(`(?<![\\p{L}\\p{N}])(?:${words})(?![\\p{L}\\p{N}])`, 'iu')] as const));
/** A large company has several of these in one week, so the kind alone proves nothing. */
const MANY_AT_ONCE = new Set(['lawsuit', 'recall', 'probe', 'fine', 'closures', 'refusal', 'order', 'approval', 'trial', 'delay']);
/** Told again for days or weeks: what was stolen, a round of job cuts, one quarter's results. A second one so soon is rare. */
const LONG_STORY = new Map([['breach', 21 * 86_400_000], ['jobcuts', 14 * 86_400_000], ['results', 10 * 86_400_000]]);
/** Taking somebody to court, or being taken there. */
const SUES = (own: Set<string>, opening: string[]) => { const i = opening.findIndex((w) => /^(?:sues|suing)$/.test(w)); return i > 0 && opening.slice(0, i).some((w) => own.has(w)); };
const OFFICE = /\bchief (?!executive|of\b)(\p{L}+)|\bhead of (\p{L}+)/iu;
const kindOf = (title: string) => KINDS.find(([, words]) => words.test(title))?.[0];

const COMMON = new Set(('the and for from with into over after amid its their this that has have had are was were will but not out how why what who whom which when where new said says say may can could would than more most '
  + 'report reports reported sources according also only just some other about between under their they them him her his our your you all any been being off per via while during before week month year years day days today '
  + 'monday tuesday wednesday thursday friday saturday sunday january february march april june july august september october november december million billion percent company companies firm group inc corp ltd plc maker giant first last next latest major big top people').split(' '));
const NUMBERS: Record<string, string> = { two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', dozen: '12' };

interface Parts { names: Set<string>; places: Set<string>; figures: Figure[]; meanings: Set<string>; words: Set<string> }
export interface Telling { sues: boolean; office?: string; opening: string[]; title: Parts; all: Parts; kind?: string; at: number }

interface Figure { value: number; unit: string }
/** "$8,037" -> 8037, "€3 billion" -> 3e9, "82 TB" -> 82. Years, dates and quarters say when, not what. */
function figures(text: string): Figure[] {
  const t = text.replace(/(\d),(?=\d{3})/g, '$1')
    .replace(/\b(two|three|four|five|six|seven|eight|nine|ten|dozen)\b/gi, (w) => NUMBERS[w.toLowerCase()])
    .replace(/\b(?:jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.? \d{1,2}\b|\b\d{1,2} (?:jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\b/gi, ' ');
  return [...t.matchAll(/(?<![\p{L}\d.-])([$£€¥₹]?) ?(?<![\d.])(\d+(?:\.\d+)?) ?(k|thousand|m|mn|million|b|bn|billion|tn|trillion)?(?![\p{L}\d]|\.\d)( ?%| per ?cent)?/giu)].flatMap(([, sign, n, unit, share]) => {
    const value = +n * ({ k: 1e3, t: 1e3, m: 1e6, b: 1e9 }[(/^t(?:n|r)/i.test(unit ?? '') ? '' : (unit ?? '')[0]?.toLowerCase()) as 'k'] ?? (/^t(?:n|r)/i.test(unit ?? '') ? 1e12 : 1));
    return !unit && !sign && !share && (value < 3 || (value >= 1900 && value < 2100)) ? [] : [{ value, unit: share ? '%' : sign }];
  });
}
/** One paper rounds what the other gives in full: $8,000 for $8,037, 720,000 for 723,000. Small counts must agree. */
const sameFigure = ({ value: a, unit: x }: Figure, { value: b, unit: y }: Figure) => sameShare({ value: a, unit: x }, { value: b, unit: y }) || (x === y || !x || !y) && (a === b || (Math.min(a, b) >= 100 && Math.abs(a - b) / Math.max(a, b) <= 0.02));
/** "Past 10%" and "10.6%" are one share. */
const sameShare = (a: Figure, b: Figure) => a.unit === '%' && b.unit === '%' && Math.max(a.value, b.value) >= 10 && Math.trunc(a.value) === Math.trunc(b.value) && (Number.isInteger(a.value) || Number.isInteger(b.value));
/** 16,000 jobs and 6% of staff, or €2.95bn and $3.5bn, do not contradict each other. */
const clash = (a: Figure[], b: Figure[]) => a.some((x) => b.some((y) => x.unit === y.unit)) && sharedFigures(a, b) === 0;

/** "$8,037", "$1.8 billion" or "2,600 posts" belongs to one event. "$2 billion" or "60 jets" may be anybody's. */
const precise = ({ value, unit }: Figure) => String(value).replace(/\.|0+$/g, '').length >= (unit === '%' ? 9 : 2) && (value >= 1000 || (unit !== '' && value >= 100 && value % 100 !== 0));

const stem = (w: string) => w.replace(/(?:ing|ed|es|s)$/, '').slice(0, 7);

function parts(text: string, own: Set<string>, lookAt = text): Parts {
  const out: Parts = { names: new Set(), places: new Set(), figures: figures(text), meanings: new Set(), words: new Set() };
  // Capitals mean something only in text written like a sentence.
  const long = (text.match(/[\p{L}’'-]{4,}/gu) ?? []).slice(1);
  const sentence = long.filter((w) => /^\p{Ll}/u.test(w)).length * 2 >= long.length;
  let rest = lookAt.toLowerCase();
  for (const [label, pattern] of MEANINGS) rest = rest.replace(pattern, () => { out.meanings.add(label); return ' '; });
  const left = new Set(rest.split(/[^\p{L}\p{N}.]+/u).map((w) => w.replace(/^\.+|\.+$/g, '')));
  // "H-1B", "A320neo", "787-9": exact, so as good as a name.
  for (const [code] of text.matchAll(/(?<![\p{L}\p{N}])(?:\p{Lu}{1,3}-?\d+\p{L}*|\d{3}-\d{1,2})(?![\p{L}\p{N}])/gu)) if (!/^(?:Q[1-4]|FY|H[12]$)/.test(code)) { out.names.add(code.toLowerCase()); out.words.add(code.toLowerCase()); }
  for (const [i, raw] of (text.match(/[\p{L}\p{N}]+(?:\.[\p{L}\p{N}]+)*/gu) ?? []).entries()) {
    const w = raw.toLowerCase();
    if (own.has(w) || /^\d/.test(w)) continue;
    if (PLACES[w] && /^\p{Lu}/u.test(raw) && !(w === 'us' && raw !== 'US')) { out.places.add(PLACES[w]); continue; }
    // "AI" and "TV" say something, "of" and "to" do not.
    if ((w.length < 3 && !/^\p{Lu}{2}$/u.test(raw)) || COMMON.has(w)) continue;
    // A name even when it is also a word: "former Target executive".
    const name = sentence && i > 0 && /^\p{Lu}\p{L}{2}/u.test(raw) && !MEANINGS.some(([label, words]) => label !== 'forecast' && new RegExp(`^${words.source}$`, 'u').test(w));
    if (name) out.names.add(stem(w));
    else if (!left.has(w)) continue;
    out.words.add(stem(w));
  }
  return out;
}

/** own: the words of the name that was searched for, which every story shares. */
export function telling(title: string, about: string, own: Set<string>, at: number): Telling {
  // Who broke the story is no part of it.
  const t = plain(title).replace(/(?::|,| -) (?:Bloomberg|Reuters|WSJ|FT|CNBC|AP|sources?|reports?)(?: (?:News|reports?|says?))?$/i, '').replace(/['’]s\b/g, '');
  const opening = t.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const office = OFFICE.exec(t);
  return { opening, sues: SUES(own, opening), office: (office?.[1] ?? office?.[2])?.toLowerCase(), title: parts(t, own), kind: kindOf(t), all: parts(`${t}. ${plain(about).replace(/['’]s\b/g, '')}`, own), at };
}

const shared = (a: Set<string>, b: Set<string>) => [...a].filter((x) => b.has(x)).length;
const sharedFigures = (a: Figure[], b: Figure[]) => a.filter((x) => b.some((y) => sameFigure(x, y))).length;
/** Meanings that almost any business story has. */
const VAGUE = new Set(['boss', 'staff', 'price', 'car', 'jet', 'chip', 'rise', 'fall', 'invest', 'build', 'customer', 'results', 'forecast', 'rate', 'tariff', 'open', 'agree']);
const weight = (p: Parts) => p.words.size + p.places.size + p.figures.length + p.meanings.size;

/** company: false for a topic, where stories of one kind come from many places. */
export function sameEvent(a: Telling, b: Telling, windowMs: number, company = true): boolean {
  if (Math.abs(a.at - b.at) > windowMs) return company && a.kind !== undefined && a.kind === b.kind && Math.abs(a.at - b.at) <= (LONG_STORY.get(a.kind) ?? 0);
  const count = (x: Parts, y: Parts) => {
    const names = [...new Set([...x.names, ...y.names])].filter((w) => x.words.has(w) && y.words.has(w)).length;
    const places = shared(x.places, y.places);
    const nums = sharedFigures(x.figures, y.figures);
    const rare = x.figures.some((n) => y.figures.some((m) => sameFigure(n, m) && (precise(n) || precise(m)))) ? 1 : 0;
    const both = [...x.meanings].filter((m) => y.meanings.has(m));
    const words = shared(x.words, y.words) - names;
    return { words, names, exact: names + nums, particular: names + places + nums, telling: both.filter((m) => !VAGUE.has(m)).length, rare, points: 2 * (names + nums) + rare + 1.5 * places + 1.2 * words + both.reduce((sum, m) => sum + (VAGUE.has(m) ? 0.6 : 1.2), 0) };
  };
  const t = count(a.title, b.title);
  const all = count(a.all, b.all);
  // Each title gives particulars that the other story never mentions: "Fresno, 210 workers" and "Indianapolis, 480 workers".
  const lacks = (x: Parts, y: Parts) => [...x.names].filter((n) => !y.words.has(n)).length + [...x.places].filter((p) => !y.places.has(p)).length + (clash(x.figures, y.figures) ? 1 : 0);
  const apart = lacks(a.title, b.all) > 0 && lacks(b.title, a.all) > 0;
  const least = Math.max(1, Math.min(weight(a.title), weight(b.title)));
  const kindsDiffer = a.kind !== undefined && b.kind !== undefined && a.kind !== b.kind;
  // One form of words, filled in twice: "EU sets tariffs on Chinese tyres", "EU sets tariffs on Chinese ceramics".
  const alike = a.opening.findIndex((w, i) => w !== b.opening[i]);
  if (alike >= (t.names > 0 ? 6 : 4) && [...a.title.words].some((w) => !b.all.words.has(w)) && [...b.title.words].some((w) => !a.all.words.has(w))) return false;
  // Two papers, one uncommon amount, and something else in common.
  if (all.rare && all.points >= 5 && !kindsDiffer && t.points >= 1) return true;
  if (apart) return t.exact >= 2 && t.points >= 4.5 && t.points / least >= 0.5;
  // The shorter title says nothing that the longer one does not.
  const within = (x: Parts, y: Parts) => weight(x) >= 1 && [...x.words].every((w) => y.words.has(w)) && [...x.meanings].every((m) => y.meanings.has(m)) && [...x.places].every((p) => y.places.has(p)) && sharedFigures(x.figures, y.figures) === x.figures.length;
  if (a.opening.join(' ') === b.opening.join(' ') || ((within(a.title, b.title) || within(b.title, a.title)) && t.points >= 1.8)) return true;
  if ((a.kind === 'refusal' && b.kind === 'approval') || (a.kind === 'approval' && b.kind === 'refusal')) return false;
  // Output up in India and down in the world are two stories, even by the same 7%.
  const way = (x: Telling) => (x.title.meanings.has('rise') ? 1 : 0) - (x.title.meanings.has('fall') ? 1 : 0);
  if (way(a) * way(b) < 0 && t.points < 6) return false;
  if ((a.office && b.office && a.office !== b.office) || (a.kind === 'lawsuit' && b.kind === 'lawsuit' && a.sues !== b.sues)) return false;
  if (company && a.kind && a.kind === b.kind) {
    if (!MANY_AT_ONCE.has(a.kind)) return true;
    // The product, the claimant or the reason must agree as well.
    return t.exact > 0 || t.words >= 1 || all.exact > 0 || all.words >= 3 || (/^(?:closures|fine)$/.test(a.kind) && all.particular > 0);
  }
  if (t.points >= (kindsDiffer ? 5 : 3) && t.points / least >= 0.42) return true;
  // One kind each, and they differ: a fine and an investigation by the same regulator.
  if (kindsDiffer) return false;
  return all.particular >= 1 && all.telling >= 1 && all.points >= 6 && all.points / Math.min(weight(a.all), weight(b.all)) >= 0.3;
}
