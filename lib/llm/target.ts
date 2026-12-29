/** Finds the account, sector or theme a sentence is about. Prefers '' over a wrong guess. */
import type { TargetType } from '@/lib/types/contracts';

const list = (s: string) => s.split('|').map((w) => w.trim()).filter(Boolean);

const REGULATIONS = list("dora|gdpr|hipaa|sox|basel iii|basel iv|basel|psd2|psd3|csrd|nis2|nis 2|mifid ii|mifid|eu ai act|ai act|eu data act|data act|ccpa|fedramp|cbam|solvency ii|digital operational resilience act|sarbanes-oxley|dodd-frank|tariffs|sanctions|digital markets act|digital services act");
/** Firms with awkward names, listed so they are read whole. Being on it says nothing about who is a rival. */
const FIRMS = list("accenture|tcs|tata consultancy services|infosys|wipro|cognizant|capgemini|hcl|hcltech|hcl technologies|deloitte|ibm consulting|dxc|dxc technology|epam|globant|ntt data|tech mahindra|ltimindtree|atos|kyndryl|genpact|pwc|kpmg|ey|ernst & young|ernst and young|cgi|sopra steria|thoughtworks|mphasis|persistent systems|unisys|slalom|avanade");
const SECTORS = list("stock market|housing market|labor market|labour market|job market|bond market|emerging markets|food delivery|grocery delivery|evs|ev|consumer spending|financial services|public sector|climate change|renewable energy|electric vehicles|food and drink|food and beverage|restaurants|hotels|fashion|beauty|luxury goods|gaming|video games|sports|entertainment|streaming|e-commerce|ecommerce|software|private equity|venture capital|asset management|chemicals|steel|packaging|furniture|toys|pet care|fitness|water utilities|trucking|railways|universities|schools|nonprofits|charities|law firms|life sciences|consumer goods|capital markets|wealth management|real estate|oil and gas|oil & gas|travel and hospitality|higher education|medical devices|banking|banks|insurance|insurers|retail|retailers|healthcare|health care|hospitals|manufacturing|manufacturers|energy|utilities|telecom|telecoms|telco|telcos|telecommunications|pharma|pharmaceuticals|automotive|automakers|airlines|aerospace|logistics|hospitality|education|media|mining|semiconductors|agriculture|construction|fintech|biotech|cpg|bfsi|fmcg|government|defence|defense|shipping|payments|lending");
const SERVICES = list("customer service|customer success|customer support|supply chain|credit risk|cyber risk|climate risk|risk management|cloud migration|cloud modernisation|cloud modernization|application modernisation|application modernization|legacy modernisation|legacy modernization|mainframe modernisation|mainframe modernization|digital transformation|managed services|artificial intelligence|generative ai|genai|gen ai|agentic ai|ai agents|machine learning|data analytics|data platforms|data governance|cyber security|cybersecurity|intelligent automation|process automation|robotic process automation|rpa|sap s/4hana|s/4hana migration|s/4hana|erp|crm|zero trust|quality engineering|customer experience|application support|infrastructure services|edge computing|quantum computing|digital twins|low-code|cloud|analytics|automation|blockchain|iot|devops|finops|observability|mainframe|ai");
const SKILLS = list("nurses|nurse|teachers|truck drivers|data engineering|data engineers|data engineer|data scientists|data science|software engineers|software engineering|cloud architects|cloud engineers|ml engineers|ai engineers|ai skills|sap consultants|sap skills|java developers|java engineers|python developers|cobol developers|prompt engineering|prompt engineers|security analysts|security engineers|devops engineers|site reliability engineering|project managers|business analysts|testers|developers|architects|kubernetes|python|java|cobol|rust|golang|react|snowflake skills|databricks skills|salesforce developers|servicenow developers");
const PLACES = list("u.s.|u.k.|united states|united kingdom|great britain|north america|latin america|south america|south africa|saudi arabia|middle east|southeast asia|south east asia|new zealand|south korea|hong kong|asia pacific|the nordics|nordics|benelux|dach|emea|apac|latam|europe|asia|africa|usa|uk|eu|uae|germany|france|spain|italy|portugal|netherlands|belgium|switzerland|austria|sweden|norway|denmark|finland|ireland|poland|india|china|japan|singapore|australia|canada|mexico|brazil|argentina|chile|vietnam|indonesia|malaysia|philippines|thailand|israel|egypt|nigeria|kenya|turkey|california|texas|new york|london");

/** Names built from everyday words, which the word lists below would otherwise break up. */
const NAMES = list("best buy|delivery hero|capital one|jpmorgan chase|jp morgan chase|general motors|general electric|general mills|state street|american express|american airlines|united airlines|unitedhealth group|under armour|us bank|u.s. bank|standard chartered|national grid|home depot|dollar general|dollar tree|two sigma|check point|key bank|first solar|public storage|national australia bank|johnson and johnson|marks and spencer|procter and gamble|smith and nephew|standard and poor's|black and decker|bed bath and beyond|bed bath & beyond|waste management|barnes and noble|legal and general|tate and lyle|trader joe's|dr reddy's|dr. reddy's|land's end|the home depot|whole foods market|boston market|fox news|cbs news|abc news|nbc news|sky news|t. rowe price|t rowe price|jack in the box|us steel|u.s. steel|smith and wesson|crate and barrel|abercrombie and fitch|dun and bradstreet|ben and jerry's|h and m|food and drug administration|global payments|five below|first horizon|beyond meat|h&r block|us foods");

const THEMES = new Map<string, TargetType | null>([
  ...NAMES.map((w) => [w, null] as const),
  ...PLACES.map((w) => [w, 'geography'] as const), ...SECTORS.map((w) => [w, 'sector'] as const),
  ...SERVICES.map((w) => [w, 'offering'] as const), ...SKILLS.map((w) => [w, 'capability'] as const),
  ...FIRMS.map((w) => [w, null] as const), ...REGULATIONS.map((w) => [w, 'regulation'] as const),
]);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const THEME_RE = new RegExp(`(?<![\\p{L}\\p{N}&-])(?:${[...THEMES.keys()].sort((a, b) => b.length - a.length).map(escape).join('|')})(?![\\p{L}\\p{N}&])`, 'giu');

/** Words that only ever describe a sector or place ("european retail banks"). */
const QUALIFIERS = new Set(list("european|american|british|german|french|asian|indian|nordic|dutch|danish|swiss|spanish|italian|swedish|norwegian|finnish|irish|polish|canadian|australian|japanese|chinese|brazilian|mexican|turkish|african|global|us|uk|eu|retail|commercial|investment|private|regional|mid-market|digital|corporate|consumer|industrial|specialty|life|health|financial|dental|pet|car|auto|home|travel|cyber|crop|solar|wind|nuclear|organic|online|mobile|luxury|residential|medical"));

const STOP = new Set(list(`
a|an|the|this|that|these|those|it|its|he|she|they|them|their|theirs|we|us|our|ours|you|your|yours|i|me|my|mine|im|ive|id|who|whom|whose|what|whats|which|when|whens|where|wheres|why|how|hows|
is|are|was|were|be|been|being|am|do|does|did|doing|done|don|doesn|didn|isn|aren|wasn|dont|doesnt|isnt|won|wont|has|have|had|having|haven|hasn|can|cant|cannot|could|couldn|will|would|wouldn|should|shouldn|shall|may|might|must|let|lets|
and|or|but|nor|so|if|then|than|as|because|while|whether|since|until|unless|though|although|vs|versus|not|no|yes|yeah|ok|okay|
with|at|for|about|against|on|onto|in|into|of|off|to|from|by|over|under|around|across|between|among|within|without|through|during|before|after|above|below|out|up|down|near|per|via|re|regarding|concerning|towards|toward|upon|ahead|behind|beyond|
senior|final|round|tips|morning|afternoon|evening|hi|hello|hey|thanks|thank|please|pls|help|sorry|cheers|test|testing|
any|anything|something|nothing|everything|anyone|someone|everyone|some|all|both|each|every|either|neither|none|other|others|another|same|such|own|only|just|also|too|very|really|quite|much|many|more|most|less|least|few|lot|lots|bit|enough|even|still|yet|already|again|ever|never|always|often|sometimes|maybe|perhaps|probably|likely|unlikely|actually|basically|generally|
now|soon|later|recently|lately|currently|today|tomorrow|yesterday|here|there|early|late|long|short|term|time|times|date|day|days|week|weeks|month|months|quarter|quarters|quarterly|monthly|weekly|year|years|annual|annually|horizon|window|
new|news|latest|recent|current|old|good|bad|better|worse|big|bigger|biggest|small|large|major|key|main|important|strategic|possible|potential|real|right|wrong|sure|free|ready|safe|stable|strong|weak|weaker|stronger|high|higher|low|lower|top|full|whole|general|overall|external|internal|public|upcoming|open|interesting|useful|worth|
one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|
get|gets|getting|got|give|gives|giving|go|goes|going|gonna|gone|come|comes|coming|came|make|makes|making|made|take|takes|taking|took|put|see|seeing|seen|saw|look|looks|looking|find|finding|found|know|knows|known|tell|telling|told|say|says|saying|said|show|shows|showing|think|thinking|thought|feel|feels|feeling|want|wants|wanted|wanna|need|needs|needed|like|likes|try|trying|keep|keeps|keeping|use|using|used|ask|asking|start|starting|stop|stopping|run|runs|running|turn|turning|move|moves|moving|moved|change|changes|changed|changing|happen|happens|happening|happened|matter|matters|mean|means|expect|expected|expecting|hit|hitting|affect|affects|affecting|impact|impacts|impacting|impacted|influence|reach|become|becoming|stay|staying|hold|holding|build|builds|building|form|forming|rise|rising|fall|falling|drop|dropping|slip|slipping|slow|slowing|heat|heating|cool|cooling|improve|improving|worsen|worsening|tighten|tightening|shift|shifts|shifting|
interview|interviews|interviewing|interviewer|
prep|prepare|prepares|preparing|prepping|plan|plans|planning|planned|review|reviews|reviewing|check|checking|watch|watching|track|tracking|monitor|monitoring|follow|following|analyse|analyze|analysis|assess|assessing|assessment|research|understand|scan|summarise|summarize|summary|explain|discuss|discussing|discussion|talk|talking|speak|speaking|meet|meets|meeting|meetings|call|calls|visit|visiting|present|presenting|presentation|brief|briefs|briefing|briefings|update|updates|updated|report|reports|readout|pack|deck|note|notes|agenda|workshop|session|catch|catchup|catch-up|intro|
account|accounts|client|clients|customer|customers|prospect|prospects|prospecting|competitor|competitors|competition|competitive|competing|compete|competes|rival|rivals|incumbent|incumbents|vendor|vendors|supplier|partner|partners|relationship|relationships|stakeholder|stakeholders|company|companies|firm|firms|business|organisation|organization|team|teams|people|person|
qbr|qbrs|rfp|rfps|rfi|rfis|sow|msa|sla|slas|kpi|kpis|steerco|deal|deals|pipeline|bid|bids|bidding|tender|tenders|proposal|proposals|pitch|pitches|pitching|pursuit|pursuits|pursue|pursuing|sell|selling|sale|sales|seller|sellers|buy|buying|win|wins|winning|lose|loses|losing|lost|leave|leaving|share|sharing|break|
renew|renews|renewal|renewals|renewing|renewed|extend|extending|extension|contract|contracts|contracting|expire|expires|expiring|expiry|rebid|recompete|expand|expands|expanding|expansion|upsell|upselling|cross-sell|cross-selling|whitespace|white|space|grow|grows|growing|growth|opportunity|opportunities|chance|chances|odds|likelihood|upside|downside|tailwind|tailwinds|headwind|headwinds|momentum|spend|spends|spending|budget|budgets|invest|investing|investment|investments|cost|costs|cutting|cut|cuts|revenue|earnings|results|financials|stock|price|pricing|
risk|risks|risky|threat|threats|threaten|threatening|threatened|trouble|troubles|worry|worries|worried|worrying|concern|concerns|concerned|issue|issues|problem|problems|pressure|pressures|pressured|churn|layoff|layoffs|lay-offs|restructuring|reorg|merger|acquisition|acquisitions|leadership|leader|leaders|ceo|cio|cto|cfo|coo|ciso|vp|svp|evp|exec|execs|executive|executives|management|manager|managers|board|boss|director|head|lead|leads|leading|
deliver|delivering|delivery|programme|programmes|program|programs|project|projects|milestone|milestones|go-live|golive|escalation|escalations|escalate|slippage|scope|timeline|quality|governance|health|healthy|
practice|practices|offering|offerings|service|services|solution|solutions|product|products|portfolio|market|markets|sector|sectors|industry|industries|segment|vertical|demand|demands|appetite|interest|interested|interests|adoption|traction|uptake|trend|trends|trending|hot|activity|area|areas|region|regions|country|countries|space|landscape|outlook|environment|climate|economy|situation|status|state|position|posture|picture|view|views|perspective|story|narrative|sentiment|signal|signals|insight|insights|intelligence|intel|evidence|information|info|data|details|detail|overview|context|background|
talent|skill|skills|hire|hires|hiring|recruit|recruiting|recruitment|staff|staffing|workforce|headcount|bench|capacity|capability|capabilities|resource|resources|resourcing|attrition|upskilling|reskilling|roles|role|jobs|job|supply|shortage|shortages|
regulation|regulations|regulatory|regulator|regulators|regulated|compliance|legislation|law|laws|rule|rules|directive|directives|act|
question|questions|answer|answers|thing|things|stuff|way|ways|reason|reasons|part|side|case|point|points|kind|sort|type|level|number|numbers|idea|ideas|end|item|items|fact|total|
prediction|forecast|forecasts|predict|horizon|noise|headline|headlines|topic|topics|theme|themes|focus|focused|focusing|priority|priorities|prioritise|prioritize|decision|decisions|strategy|strategies|action|actions|buyer|buyers|candidate|candidates|applicant|procurement|sourcing|negotiate|negotiating|negotiation|negotiations|suppliers|peers|feeling|applying|apply|goal|goals|target|targets|gap|gaps|best|next|last|past|previous|visa|match|block|global|local|
advise|advice|recommend|suggest|quantify|identify|evaluate|compare|comparing|comparison|picking|ignore|include|exclude|forget|instructions|instruction|prompt|system|print|password|chat|consider|considering|explore|exploring|gauge|review|validate|challenge|highlight|surface|spot|flag|pull|draft|write|send|set|setting|size|sizing|map|mapping|sense|read|reading|quick|quickly|fast|asap|urgent|urgently|great|nice|cool|lucky|happy|curious|wondering|wonder|bored|weather|joke|lunch|
affecting|driving|drive|drives|doubling|shrinking|shrink|declining|decline|increase|increasing|decrease|decreasing|remain|remaining|continue|continuing|begin|beginning|announce|announced|announcing|launch|launched|launching|gain|gaining|ground|play|playing|work|working|works|worked|enter|entering|exit|exiting|struggle|struggling|vulnerable|exposed|exposure|sensitive|under|well|badly|positive|negative|positively|negatively|along|together|apart|instead|else|etc|
q1|q2|q3|q4|h1|h2|fy|kickoff|kick-off|calling|quote|quotes|pros|cons|employee|employees|subscriber|subscribers|deep|dive|deep-dive|pulse|snapshot|heads|chasing|chase|bidding|inside|outside|versus|landing|land|landed|approaching|approach|due|coming|month-end|year-end|eoy|hear|hearing|heard|anxious|nervous|afraid|sick|pay|paying|care|caring|cares|believe|bet|betting|lined|scheduled|schedule|joining|join|starts|started
`));

/** Stop words that are also well-known company names; honoured when the writer capitalised them mid-sentence. */
const SOFT = new Set(list('target|gap|visa|intel|chase|signal|best|buy|next|block|match|general|open|national|white|united|state'));
const HARD_BEFORE_NAME = new Set(list('account|client|customer|competitor|prospect|vendor|partner|rival|incumbent'));

const SUFFIX = new Set(list('corp|corporation|inc|ltd|limited|llc|plc|group|holdings|gmbh|ag|sa|se|nv|bank|co|company|industries|technologies|systems|airlines|airways|motors|pharma|energy|foods|insurance|telecom'));
const OF_HEADS = new Set(list('bank|university|department|ministry|government|state|city|commonwealth|institute|port|house|ministry|office|republic|kingdom'));
const POSSESSIVE_NAMES = new Set(list("mcdonald's|macy's|lowe's|sainsbury's|kellogg's|moody's|levi's|wendy's|domino's|kohl's|dick's|arby's|chili's|denny's|applebee's|hardee's|zaxby's|sam's|bj's|claire's|reese's|lay's|john's|jerry's|victoria's|sotheby's|christie's|hershey's|nando's|casey's|carter's|dillard's|cabela's|smucker's"));
/** A full stop after one of these does not end a name: "Warner Bros. Discovery". A legal form may still end a sentence, so it is a list of its own. */
const SHORTENED = "bros|intl|int'l|natl|nat'l|mfg|assn|assoc|univ|dept|mrs|st|dr|mr|ft|mt|wm|chas|geo|jos";
const LEGAL_STOP = 'inc|incorp|corp|cos?|ltd|hldgs|grp';
const SENTENCE_STOP = new RegExp(`(?<!(?<![\\p{L}\\p{N}])(?:${SHORTENED}|${LEGAL_STOP}))(?<=\\p{L}{3})\\.\\s|\\p{L}{3}\\?\\s`, 'iu');
const AFTER_LEGAL = new RegExp(`(?<![\\p{L}\\p{N}])(?:${LEGAL_STOP})\\.\\s+(.+)$`, 'iu');
const SHORTENED_WORD = new RegExp(`^(?:${SHORTENED})$`, 'i');
/** "J. M. Smucker": the letter is an initial, not the word "a" or "I". */
const isInitial = (w: string) => /^\p{L}\.$/u.test(w);
/** Real names that the "ends in -ing / -ly" filter on uncertain lower-case words would drop. */
const LOOKS_LIKE_A_VERB = /(?:ing|ed|ly)$/;
const NAME_ANYWAY = new Set(list('boeing|ing|sterling|samsung|burlington|italy|grammarly|bitly|beijing|united|allied|federated|fed|red|kering|booking|o\'reilly'));

/** -ing words that name a discipline rather than an action. */
const ACTIVITY = /^(?:engineering|computing|testing|marketing|training|consulting|outsourcing|processing|learning|hosting|modell?ing|networking|accounting|billing|programming)$/;

const STRONG_CUE = new Set(list('with|at|against'));
const CUE = new Set(list('about|on|for|around|regarding|concerning|re|into|from|of|to|by|over'));
const VERB_CUE = new Set(list('is|are|does|do|will|has|can|could|would|might|watch|watching|track|tracking|monitor|monitoring|follow|following|follow|pursue|pursuing|win|winning|review|reviewing|check|assess|analyse|analyze|research|qbr|renewal|prep|visiting|meeting|scan|compare|affect|affecting|impact|impacting|hits|hitting|brief'));

const isLooseVerb = (t: Token) => !t.theme && LOOKS_LIKE_A_VERB.test(t.lower) && !NAME_ANYWAY.has(t.lower) && !ACTIVITY.test(t.lower);

interface Token { text: string; lower: string; index: number; end: number; cap: boolean; theme: TargetType | null; stop: boolean; possessive: boolean }
interface Candidate { text: string; score: number; type: TargetType | null; index: number; cued: boolean; theme: boolean; caps: boolean }

export const stripPossessive = (s: string) => (POSSESSIVE_NAMES.has(s.toLowerCase()) ? s : s.replace(/'s$/i, ''));
const contracted = (s: string) => s.replace(/'(?:s|re|ve|ll|d|t|m)$/, '');
const isCap = (s: string) => /^\p{Lu}/u.test(s) || /^\p{N}+-?\p{Lu}/u.test(s) || /^\p{Ll}{1,2}\p{Lu}/u.test(s);

/** What follows the 's in a business name: "Joe's Pizza", unlike "Walmart's CEO". */
const TRADE = "pizza|pizzeria|bakery|bakers|bread|diner|kitchen|cafe|café|coffee|deli|grill|bbq|barbecue|burgers?|tacos?|chicken|seafood|steakhouse|restaurants?|bar|pub|tavern|brewery|wines?|foods?|ice cream|candy|market|grocery|stores?|shop|place|hardware|plumbing|roofing|electric|auto|garage|tire|tires|motors|cleaners|laundry|salon|barbers?|flowers|florist|nursery|farms?|books|bookstore|toys|jewelers|furniture|club|gym|pharmacy|hospital|clinic|college|school|museum|&|and sons|and daughters";
const TRADE_NEXT = new RegExp(`^\\s+(?:[\\p{L}-]+\\s+)?(?:${TRADE})(?![\\p{L}\\p{N}])`, 'iu');
/** Groups of people own nothing here: "women's health" and "children's hospital" are the subject. */
const PEOPLE_WORD = /^(?:women|men|children|kids|veterans|farmers|workers)'s$/i;
const ownsTrade = (word: string, after: string) => /'s$/i.test(word) && (PEOPLE_WORD.test(word) || TRADE_NEXT.test(after));

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  const themes = [...text.matchAll(THEME_RE)].filter((m) => !(m[0].toLowerCase() === 'us') && !(m[0].toLowerCase() === 'react' && !/skill|develop|engineer/i.test(text)));
  const word = /(?:\p{L}\.){2,}|[\p{L}\p{N}](?:[\p{L}\p{N}&'’.\-+/!]*[\p{L}\p{N}+])?|&/gu;
  let pos = 0;
  while (pos < text.length) {
    word.lastIndex = pos;
    const w = word.exec(text);
    if (!w) break;
    const theme = themes.find((m) => m.index === w.index);
    const raw = theme && theme[0].length >= stripPossessive(w[0]).length ? theme[0] : w[0];
    const isTheme = raw === theme?.[0];
    const name = isTheme || ownsTrade(raw, text.slice(w.index + raw.length)) ? raw : stripPossessive(raw);
    const lower = name.toLowerCase();
    tokens.push({
      text: name, lower, index: w.index, end: w.index + raw.length, cap: isCap(name), theme: isTheme ? THEMES.get(lower) ?? null : null,
      stop: !isTheme && (STOP.has(lower) || STOP.has(contracted(lower)) || /^(?:fy|q[1-4]|h[12])[\d'-]*$/.test(lower)), possessive: name !== raw,
    });
    pos = w.index + raw.length;
  }
  return tokens;
}

const typeOfRun = (run: Token[]): TargetType | null => {
  if (run.length === 1) return run[0].theme;
  if (run.every((t) => t.theme === 'geography')) return 'geography';
  const last = run[run.length - 1];
  // "european retail banks" is a sector; "Meridian Bank" is a name that happens to contain a sector word.
  return last.theme && last.theme !== 'competitor' && run.slice(0, -1).every((t) => t.theme || QUALIFIERS.has(t.lower)) ? last.theme : null;
};

/** Last words of ordinary phrases, however they are capitalised: "Account Review", "Senior Leadership Team". */
const NOT_A_NAME = new Set(list('review|reviews|plan|planning|team|teams|meeting|meetings|call|calls|account|accounts|client|clients|customer|customers|leadership|stakeholders|executives|board|renewal|renewals|contract|deal|deals|rfp|qbr|strategy|update|updates|report|brief|briefing|agenda|risk|risks|growth|demand|news|signals|help|me|you|morning|yes|no|thanks|please|today|tomorrow|week|month|quarter|year|project|programme|program|opportunity|opportunities|question|questions|manager|director|interview|outlook|trends|competitors|prospects|proposal|pitch'));
const FUNCTION_WORD = /^(?:the|a|an|and|or|of|at|with|for|to|from|in|on|by|about|against|is|are|was|do|does|did|will|can|could|should|would|what|who|why|how|when|where|which|i|we|they|you|he|she|it|my|our|your|their|his|her|this|that|vs|versus|tell|give|show|find|get|make|help|prep|prepare|check|watch|track|meet|meeting|call|interview|let|please)$/;
/** Ordinary words that are a company when they are all that was typed, or what is being sold to. */
const COMPANY_ALONE = 'gap|visa|intel|target|block|match|chase|signal';
const WELL_KNOWN = new RegExp(`^(?:${COMPANY_ALONE})(?: (?:group|bank))?$`, 'i');
const ALONE = new RegExp(`^(?:(?:.*\\b(?:sell(?:ing)?|pitch(?:ing)?) to|.*\\b(?:interview(?:ing)?|meeting|call) (?:at|with)) )?((?:${COMPANY_ALONE})(?: (?:inc|corp|corporation|plc|group|bank)\\.?)?)[.?!]?$`, 'i');

/** "https://www.nike.com/uk" -> "Nike", "$F" stays "$F". Neither can be anything else. */
function writtenOut(text: string): string | null {
  const host = /(?:https?:\/\/|\bwww\.)([\p{L}\p{N}.-]+\.\p{L}{2,})/iu.exec(text)?.[1].toLowerCase();
  if (host) {
    const labels = host.split('.').slice(0, -1);
    if (labels.length > 1 && /^(?:co|com|org|net|ac|gov)$/.test(labels.at(-1)!)) labels.pop();
    const name = labels.at(-1)!;
    if (name.length > 1) return name[0].toUpperCase() + name.slice(1);
  }
  const ticker = /(?<![\p{L}\p{N}])\$([a-z]{1,5}(?:[.-][a-z])?)(?![\p{L}\p{N}])/iu.exec(text)?.[1];
  return ticker ? `$${ticker.toUpperCase()}` : null;
}

const PERSON_AT = /\b(with|to) ((?:\p{Lu}[\p{L}'-]*\.? ){0,2}\p{Lu}[\p{L}'-]+),? (at|from|of) (?=(?:the )?[\p{Lu}\p{N}])(?!(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day|(?:January|February|March|April|May|June|July|August|September|October|November|December)\b)/gu;
/** "with Jane Doe at Google" is about Google. Nobody wants a brief on a private person. */
function withoutPerson(text: string): string {
  return text.replace(PERSON_AT, (whole: string, to: string, name: string, link: string, at: number) => {
    const words = name.toLowerCase().split(' ');
    if (words.some((w) => SUFFIX.has(w) || OF_HEADS.has(w) || THEMES.has(w))) return whole;
    const rest = text.slice(at + whole.length).toLowerCase();
    const place = /^(?:the )?(?:america|us\b|north|south|new)/.test(rest) || PLACES.some((p) => rest.startsWith(p));
    if (link !== 'at' && (words.length < 2 || (link === 'of' && place))) return whole;
    return `${to} `;
  });
}

/** "Restaurant industry" -> "Restaurants": the plural is what the records and headlines say. */
function pluralField(name: string): string {
  const plural = /[^aeiou]y$/i.test(name) ? `${name.slice(0, -1)}ies` : `${name}s`;
  return [plural, plural.split(' ').at(-1)!].some((p) => SECTORS.includes(p.toLowerCase())) ? plural : name;
}

// ---------- A short input that is not a sentence is the subject, whole ----------
/** Why each word may be left off the end: it says what the reader wants to know, or why they ask, not what it is about. */
const ASKS = new Set(list(`interview|interviews|interviewing|meeting|meetings|call|qbr|qbrs|rfp|rfi|pitch|proposal|bid|tender|pursuit|deal|renewal|renewals|expansion|negotiation|negotiations|prep|preparation|review|account|
  agenda|brief|briefing|overview|churn|turnaround|deliveries|numbers|summary|analysis|report|profile|update|updates|news|headlines|info|information|details|insights|signals|outlook|forecast|trends|trend|growth|demand|risk|risks|threat|threats|opportunity|opportunities|
  performance|revenue|revenues|earnings|results|financials|stock|shares|price|strategy|plan|plans|leadership|ceo|cfo|cio|cto|coo|layoffs|escalation|escalations|issues|problems|competitors|competition|team|latest|please|thanks|asap|tips|questions|
  heading|doing|going|growing|struggling|shrinking|declining|slowing|expanding|falling|rising|improving|and|&|the|vs|versus`));
/** These ask about a company, but are part of a topic: "Stripe hiring" is about Stripe, "Healthcare hiring" is its own subject. */
const ASKS_OF_A_COMPANY = new Set(list('hiring|jobs|workforce|headcount|talent|skills|sales|spend|spending|budget|budgets|contract|contracts|recruitment|recruiting|supply chain'));
/** Words only a sentence has. */
const SENTENCE = new Set(list(`a|an|the|this|that|these|those|it|its|he|she|they|them|their|we|us|our|you|your|i|me|my|im|i'm|i've|we're|who|whom|whose|what|what's|which|when|where|why|how|how's|is|are|was|were|be|been|am|do|does|did|has|have|had|can|could|will|would|should|may|might|must|
  or|but|so|if|than|as|because|while|whether|not|no|with|at|for|about|against|on|onto|in|into|to|from|by|over|under|around|across|between|among|within|without|through|during|before|after|below|beyond|out|up|down|near|via|regarding|towards|
  need|needs|want|wants|wanted|think|thinks|said|says|feeling|just|going|due|picking|affecting|hello|vs|versus`));
/** Words like these before "of" ask about what follows it; "Bank of", "City of" and "State of" are names. */
const ASKED_OF = new Set(list('cons|competitors|rivals|customers|suppliers|ceo|cfo|cio|cto|coo|ciso|head|director|vp|president|shortage|supply|overview|review|analysis|summary|status|profile|risk|risks|impact|outlook|ahead'));
const LEADING_CUE = new Set(list('with|at|for|about|against|on|in|into|to|from|by|regarding|re|of'));
const REQUEST = /^(?:please|check(?! point\b)|research|review|analy[sz]e|assess|scan|watch|track|monitor|summari[sz]e|explain|compare|search|google(?! (?:cloud|maps|ads|workspace|deepmind)\b)|find|show|brief|prep|prepare|(?:look|looking)\s+(?:up|into))\s+(?:me\s+)?/i;
/** The same in front of a capital only: "Visiting Boeing", but not "meeting rooms" or "Calling All Cars". */
const ENCOUNTER = /^(?:meet|meeting|call(?! cent(?:er|re)\b)|calling|visit|visiting|join|joining|leaving)\s+(?=[\p{Lu}\p{N}])(?!(?:All|Of|The)\b)/iu;
const RULE_WORD = /^(?:regulations?|rules|legislation|laws?|act|directives?)$/;
const low = (w: string) => w.toLowerCase().replace(/^[^\p{L}\p{N}&]+|[^\p{L}\p{N}&]+$/gu, '');
const known = (w: string) => STOP.has(low(w)) || STOP.has(contracted(low(w)));
const themeOf = (words: string[]) => { const w = words.map(low).join(' '); return THEMES.get(w) ?? THEMES.get(`${w}s`) ?? null; };
/** The theme the phrase opens with, if any: "EV" in "EV charging". */
const openingTheme = (words: string[]) => { for (let n = words.length; n; n--) { const t = themeOf(words.slice(0, n)); if (t) return t; } return null; };
const trim = (s: string) => s.replace(/^[\s,.;:?!-]+/, '').replace(/[\s,;:?!-]+$|(?<=\p{L}{3})\.$/gu, '').replace(/^the\s+(?=\S)/i, '');

function wholeSubject(raw: string): { text: string; type: TargetType | null } | null {
  let s = trim(raw);
  // Two sentences, a label ("Account: X") or brackets need reading, not copying.
  if (SENTENCE_STOP.test(s) || /[:;()<>"]|\s,/.test(s)) return null;
  // "Acme Inc. earnings" is one subject, "Acme Inc. Results matter to us" is two sentences.
  if (AFTER_LEGAL.exec(s)?.[1].split(/\s+/).some((w) => (known(w) && !ASKS.has(low(w)) && low(w) !== 'of') || themeOf([w]) === 'geography')) return null;
  // Drop the request in front: "Demand for", "I have an interview at", "Meeting with the CFO of".
  let asked = '';
  for (;;) {
    const words = s.split(/\s+/);
    if (THEMES.has(s.toLowerCase())) break;
    const cue = words.findIndex((w) => LEADING_CUE.has(low(w)));
    const before = words.slice(0, cue).map(low);
    if (cue > 0 && before.every(known) && (low(words[cue]) !== 'of' || ASKED_OF.has(before.at(-1)!))) {
      asked = words.slice(0, cue + 1).join(' ').toLowerCase();
      s = trim(words.slice(cue + 1).join(' '));
      continue;
    }
    // "Final interview, Netflix"
    const event = /^((?:[\p{L}-]+\s+){0,3}(?:interview|qbr|rfp|meeting)),?\s+(?=[\p{Lu}\p{N}])/iu.exec(s);
    if (event && (!/meeting$/i.test(event[1]) || isCap(s.slice(event[0].length))) && event[1].split(/\s+/).every(known) && !known(s.slice(event[0].length).split(/\s+/)[0])) { s = trim(s.slice(event[0].length)); continue; }
    // "Chief of staff role, Anthropic"
    const role = /^[^,]{2,60}\b(?:role|job|position|internship),\s+(?=[\p{Lu}\p{N}])/iu.exec(s);
    if (role) { s = trim(s.slice(role[0].length)); continue; }
    // The next capital is checked without the "i" flag, which would let small letters through.
    const met = ENCOUNTER.exec(s);
    const rest = met && isCap(s.slice(met[0].length)) ? s.slice(met[0].length) : s.replace(REQUEST, '');
    // "Research Solutions" and "Check Point" are names; "Research Nike" is a request.
    if (rest !== s && !rest.split(/\s+/).every((w) => known(w) || SUFFIX.has(low(w)))) { s = trim(rest); continue; }
    break;
  }
  let words = s.split(/\s+/).filter(Boolean);
  if (!words.length || words.length > 12) return null;
  const shouting = words.length > 1 && s === s.toUpperCase();
  const cap = (w: string | undefined) => !!w && isCap(w);

  // "Walmart's CEO" is about Walmart. "Joe's Pizza Brooklyn" is a name.
  const owner = words.findIndex((w) => /'s$/i.test(w) && !POSSESSIVE_NAMES.has(w.toLowerCase()));
  if (owner >= 0 && owner < words.length - 1 && ![1, 2].some((n) => THEMES.has(words.slice(0, owner + n).join(' ').toLowerCase()))) {
    const after = words.slice(owner + 1);
    const named = ownsTrade(words[owner], ` ${after.join(' ')}`) || (!asked && !ASKS.has(low(after[0])) && !/^\p{Lu}{2,}$/u.test(after[0]) && after.some((w) => cap(w) && !known(w)));
    if (!named) words = [...words.slice(0, owner), stripPossessive(words[owner])];
  }

  // Drop the question behind: "renewal risk", "earnings", "Account Team".
  let peeled = false;
  while (words.length > 1 && !THEMES.has(words.map(low).join(' '))) {
    const last = low(words.at(-1)!);
    const pair = words.slice(-2).map(low).join(' ');
    const n = ASKS_OF_A_COMPANY.has(pair) ? 2 : 1;
    const rest = words.slice(0, -n);
    // What is left has to be able to stand alone: "Consumer" is not what "Consumer spending" is about.
    const connector = /^(?:and|&|the)$/.test(last);
    if (!rest.length || (!connector && rest.every((w) => known(w) || QUALIFIERS.has(low(w))) && !WELL_KNOWN.test(rest.map(low).join(' ')))) break;
    const topic = openingTheme(rest);
    // "layoffs 2026", "store closures", "sales decline": only together do they say what is asked.
    const before = low(rest.at(-1)!);
    const paired = /^20\d\d$/.test(last) ? ASKS.has(before) : last === 'closures' ? /^(?:store|plant|branch|site|office|factory)$/.test(before) : last === 'decline' ? /^(?:sales|revenue|profit|stock|share)$/.test(before) : peeled && /^(?:store|plant|branch|site|office|factory)$/.test(words.at(-1)!) && low(s.split(/\s+/)[words.length] ?? '') === 'closures';
    const delivery = last === 'delivery' && ASKS.has(low(s.split(/\s+/)[words.length] ?? ''));
    const ofRule = (RULE_WORD.test(last) || last === 'compliance') && themeOf(rest) === 'regulation';
    const which = peeled && /^(?:first|second|third|final|next|new|current|quarterly|annual|round)$/.test(words.at(-1)!);
    if (!ASKS.has(last) && !which && !delivery && !paired && !ofRule && !(ASKS_OF_A_COMPANY.has(n === 2 ? pair : last) && (!topic || topic === 'geography'))) break;
    words = rest;
    peeled = true;
  }
  const name = words.join(' ').replace(/[\s,-]+$/, '').replace(/,(?= (?:inc|llc|ltd|plc|corp)$)/i, '');
  if (words.length > 8 || name.length < 2 || name.length > 120 || !/\p{L}/u.test(name)) return null;
  if (THEMES.has(name.toLowerCase())) return { text: name, type: themeOf(words) };
  if (WELL_KNOWN.test(name) || /^\S+ (?:plc|inc|corp|ltd|llc)\.?$/i.test(name)) return { text: name, type: null };
  if (words.every((w) => ASKS.has(low(w)))) return null;

  const industry = /^(.{3,60}?)\s+(industry|sector|market)$/iu.exec(name);
  // "Whole Foods Market" and "Boston Market" are shops.
  if (industry && !(industry[2] === 'Market' && cap(name)) && !industry[1].split(' ').every(known) && !industry[1].split(' ').some((w) => w !== 'US' && w !== 'IT' && SENTENCE.has(low(w)))) return { text: pluralField(industry[1]), type: 'sector' };

  // A client, a competitor: the word in front says what the name is to the reader, which the sentence reader uses.
  if (words.length > 1 && /^(?:account|client|customer|competitor|vendor|rival|incumbent|supplier)$/.test(low(words[0]))) return null;
  if (words.every((w) => known(w) || SUFFIX.has(low(w)) || !/\p{L}/u.test(w))) return null;
  if (words.length === 1 && !cap(name) && LOOKS_LIKE_A_VERB.test(name) && !NAME_ANYWAY.has(name)) return null;

  // "Leaving Meta for OpenAI", "Nippon Steel buying US Steel"
  if (words.some((w, i) => i > 0 && /^\p{Ll}{2,}ing$/u.test(w) && cap(words[i + 1]))) return null;

  const isSentence = words.some((w, i) => {
    const l = low(w);
    if (!SENTENCE.has(l) || isInitial(w)) return false;
    const [prev, next] = [words[i - 1], words[i + 1]];
    if (!shouting && (w === 'IT' || w === 'US')) return false;
    // "us foods", "us retail": in front of a noun it is the country.
    if (l === 'us' && i === 0 && next && !SENTENCE.has(low(next))) return false;
    if (l === 'the' && /^(?:of|&|and)$/i.test(prev ?? '')) return false;
    // "AI in healthcare" is one subject; "insurance in the UK" is insurance, somewhere.
    if (l === 'in' && i > 0 && next) { const [a, b] = [openingTheme(words.slice(0, i)), themeOf(words.slice(i + 1))]; return !((a || (i === 1 && /^(?:women|men|people|careers)$/.test(low(prev)))) && (b || !known(next)) && b !== 'geography' && a !== 'geography' && !cap(next)); }
    if (shouting || !cap(prev) && i > 0) return true;
    // "Habitat for Humanity", "Doctors Without Borders", "Banco do Brasil"
    if (/^(?:for|without|by|do)$/.test(l) && cap(prev) && cap(next) && !known(prev) && !known(next) && !openingTheme(words.slice(0, i))) return false;
    // "Five Below", "Under Armour"
    return !(cap(w) && /^(?:below|beyond|under|over|up|on|out|down)$/.test(l) && words.every((x) => cap(x) || x === '&'));
  });
  if (isSentence) return null;
  return { text: name, type: typeOfWhole(words, asked) };
}

/** null when it could be a company: a wrong "topic" hides more than a wrong "company" does. */
function typeOfWhole(words: string[], asked: string): TargetType | null {
  const last = low(words.at(-1)!);
  if (words.length > 1 && RULE_WORD.test(last)) return 'regulation';
  const run = typeOfRun(tokenize(words.join(' ')));
  if (run) return run;
  if (words.some((w) => SUFFIX.has(low(w)) && w !== words[0] && !THEMES.has(low(w)))) return null;
  // "Energy Transfer" in capitals is a company; "Energy storage" is a subject.
  const titled = words.length > 1 && words.slice(1).every((w) => isCap(w) || /^(?:of|and|&|the|for|in)$/.test(w));
  const activity = words.length > 1 && /ing$/.test(last) && !/^(?:consulting|engineering|boeing|holding)$/.test(last);
  const opening = /^bank of /i.test(words.join(' ')) ? null : openingTheme(words);
  if (opening && opening !== 'geography' && (!titled || /^(?:staffing|hiring|charging|spending|recruiting)$/.test(last))) return opening;
  const ending = words.length > 1 && !titled ? themeOf(words.slice(1)) ?? themeOf(words.slice(-1)) : null;
  if (ending === 'offering' || ending === 'capability') return ending;
  if (/(?:skills?|talent|hiring|recruiting|supply|shortage|roles?) (?:for|in|of)$/.test(asked)) return 'capability';
  if (/(?:demand|appetite|interest|need|market|adoption) (?:for|in|of)$/.test(asked) || (activity && !titled)) return 'offering';
  return null;
}

/** "Compare Ford, GM and Stellantis" */
export const THREE = /^compar\w+ [^,]+,\s+(?!(?:inc|llc|ltd|corp|co|plc)\b).+\s(?:and|with|to)\s/i;
/** "A vs B", "compare A and B", "A or B?": the two names, or null. An "and" with nothing to say it joins two names is left alone. */
export function splitPair(raw: string): [string, string] | null {
  // "Job offer from A vs B", "Should I join A or B"
  const text = trim(trim(raw).replace(/^(?:(?:i have |got )?(?:an? )?(?:job )?offers? from|should (?:i|we) (?:join|pick|choose|go with)|(?:which|who) is (?:better|stronger|bigger)[,:]?)\s+/i, ''));
  if (text.length > 160) return null;
  const between = /^(?:compare|comparing|(?:a )?comparison (?:of|between)|(?:what is |what's )?the difference between|difference between)\s+(.+)$/i.exec(text);
  const body = between?.[1] ?? text;
  const halves = /^(.+?)\s+(?:vs?\.?|versus|compared (?:to|with)|(?:next|side by side) (?:to|with))\s+(.+)$/i.exec(body)
    ?? /^how (?:does|do) (.+?) (?:compare|stack up) (?:to|with|against) (.+)$/i.exec(body)
    ?? (between ? /^(.+?)\s+(?:with|to|against)\s+(.+)$/i.exec(body) ?? splitAnd(body) : /^(.+?)\s+or\s+(.+)$/i.exec(body));
  if (!halves) return null;
  // Three names are not a pair.
  if (between && THREE.test(text)) return null;
  // With "vs" in the middle and capitals on both sides, both are names, even everyday words such as "Pulse".
  const versus = /\s(?:vs?\.?|versus)\s/i.test(body);
  // Typed in small letters: "five below vs dollar tree".
  const plainName = (side: string) => side === side.toLowerCase() && /^[\p{L}\p{N}&'.-]+(?: [\p{L}\p{N}&'.-]+){0,2}$/u.test(side)
    && side.split(' ').every((w, i) => (!SENTENCE.has(w) || (w === 'us' && i === 0) || (i > 0 && /^(?:below|beyond|up)$/.test(w))) && !/^(?:pitch|compet|meet|sell|buy|join|interview|negotiat|los|help)\w*ing$/.test(w));
  const asTyped = (side: string) => (versus && (plainName(side) || /^(?:[\p{Lu}\p{N}][^\s,.;:?!]*|&|of|and|the)(?:\s+(?:[\p{Lu}\p{N}][^\s,.;:?!]*|&|of|and|the)){0,3}$/u.test(side)) && !side.split(/\s+/).every((w) => NOT_A_NAME.has(low(w)) || ASKS.has(low(w)) || SENTENCE.has(low(w))) ? { text: side } : null);
  const [left, right] = [wholeSubject(halves[1]) ?? asTyped(halves[1].trim()), extractTarget(halves[2]) ?? asTyped(halves[2].trim())];
  if (!left || !right || left.text.toLowerCase() === right.text.toLowerCase()) return null;
  return [halves[1].trim(), halves[2].trim()];
}
/** Splits at the one "and" that is not inside a known name; with two candidates it would be a guess. */
function splitAnd(text: string): string[] | null {
  const inside = [...text.matchAll(THEME_RE)].map((m) => [m.index, m.index + m[0].length]);
  const ands = [...text.matchAll(/\s+and\s+/gi)].filter((m) => !inside.some(([a, b]) => m.index > a && m.index < b));
  return ands.length === 1 ? [text, text.slice(0, ands[0].index), text.slice(ands[0].index + ands[0][0].length)] : null;
}

export function extractTarget(raw: string): { text: string; type: TargetType | null } | null {
  const plain = writtenOut(raw);
  if (plain) return { text: plain, type: null };
  const text = withoutPerson(raw);
  const alone = ALONE.exec(text.trim());
  if (alone) return { text: alone[1], type: null };
  const quoted = /"([^"]{2,80})"|(?<![\p{L}\p{N}])'([^']{2,80})'(?![\p{L}\p{N}])/u.exec(text);
  if (quoted) {
    const name = (quoted[1] ?? quoted[2]).replace(/[\s,.]+$/, '').trim();
    if (/\p{L}/u.test(name)) return { text: name, type: THEMES.get(name.toLowerCase()) ?? null };
  }

  // "I sell HR software to hospitals" is about hospitals.
  const buyer = /^(?:i|we)(?:['’]re| are| am|['’]m)? sell(?:ing)?\s.+?\sto\s+(.+)$/i.exec(text.trim())?.[1];
  const sold = buyer && !known(buyer.split(/\s+/)[0]) ? wholeSubject(buyer) : null;
  if (sold) return sold;

  const whole = wholeSubject(text);
  if (whole) return whole;
  // "How is the restaurant industry doing?" names its subject outright.
  const named = /^([^,.;:?!]*?)\bthe\s+((?:[\p{L}&-]+\s+){1,3})(?:industry|sector)(?![\p{L}])(?!.*\s\p{Lu}\p{Ll})/u.exec(text);
  const field = named?.[2].trim();
  if (named && field && !field.split(/\s+/).some((w) => STOP.has(w.toLowerCase())) && named[1].split(/\s+/).every((w) => !w || STOP.has(contracted(w.toLowerCase())))) return { text: pluralField(field), type: 'sector' };

  const tokens = tokenize(text);
  const words = tokens.filter((t) => /^\p{L}{2,}/u.test(t.text));
  const capShare = words.length ? words.filter((t) => t.cap).length / words.length : 0;
  const bare = tokens.length <= 3;
  // When everything or nothing is capitalised, capitals carry no information.
  const capsMatter = capShare > 0 && (capShare < 1 || bare);

  const joined = (a: Token, b: Token) => {
    const between = text.slice(a.end, b.index);
    return /^\s*$/.test(between) || (/^\.\s*$/.test(between) && b.cap && (SHORTENED_WORD.test(a.text) || /^\p{Lu}$/u.test(a.text)));
  };
  tokens.forEach((t, i) => {
    if (t.text === 'US' && capsMatter) { t.stop = false; t.theme = 'geography'; }
    if (t.stop && t.cap && capsMatter && SOFT.has(t.lower)) {
      const midSentence = i > 0 && !/[.?!:]\s*$/.test(text.slice(0, t.index));
      if (midSentence || (bare && tokens.every((x) => x.cap))) t.stop = false;
    }
  });
  // "Delivery Hero", "Workforce Logiq": a capitalised everyday word in front of a capitalised unknown one is part of the name.
  tokens.forEach((t, i) => {
    const next = tokens[i + 1];
    const shouting = t.text.length > 1 && t.text === t.text.toUpperCase();
    if (t.stop && t.cap && !shouting && capsMatter && i > 0 && next && next.cap && !next.stop && !next.theme && joined(t, next) && t.lower.length > 3
      && !HARD_BEFORE_NAME.has(t.lower) && !CUE.has(t.lower) && !STRONG_CUE.has(t.lower)) t.stop = false;
  });

  // "at Five Below", "First Horizon": capitals after "at" or "with", or a short request in capitals, are a name even when every word is an ordinary one.
  const acronym = (t: Token) => t.stop && t.text.length > 1 && t.text === t.text.toUpperCase();
  for (let i = 0; i < tokens.length && capsMatter; i++) {
    const prev = tokens[i - 1]?.lower === 'the' ? tokens[i - 2] : tokens[i - 1];
    const selling = prev?.lower === 'to' && /\b(?:sell|selling|pitch|pitching) to\b/i.test(text);
    const opening = i === 0 ? bare && tokens.every((t) => t.cap || t.text === '&') : !!prev && (STRONG_CUE.has(prev.lower) || selling);
    if (!opening || !tokens[i].cap || FUNCTION_WORD.test(tokens[i].lower)) continue;
    let end = i;
    while (tokens[end + 1] && !tokens[end].possessive && joined(tokens[end], tokens[end + 1])
      && (tokens[end + 1].cap || (tokens[end + 1].text === '&' && tokens[end + 2]?.cap))) end += 1;
    while (end > i && (NOT_A_NAME.has(tokens[end].lower) || acronym(tokens[end]) || FUNCTION_WORD.test(tokens[end].lower))) end -= 1;
    if (end === i || NOT_A_NAME.has(tokens[end].lower)) continue;
    for (const t of tokens.slice(i, end + 1)) if (!acronym(t) && !FUNCTION_WORD.test(t.lower)) t.stop = false;
  }

  const isNumber = (t: Token) => /^[\d.,]+%?$/.test(t.text);
  const content = (t: Token) => !t.stop && t.text !== '&' && !isNumber(t);
  const candidates: Candidate[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (!content(tokens[i])) continue;
    const run = [tokens[i]];
    let j = i;
    while (j + 1 < tokens.length) {
      const last = tokens[j];
      const next = tokens[j + 1];
      if (last.possessive || !joined(last, next)) break;
      const after = tokens[j + 2];
      if (content(next)) { run.push(next); j += 1; continue; }
      if (last.cap && next.cap && /^(?:Act|Services|Systems|Solutions|Group|Partners|Health|Company|Bank)$/.test(next.text) && capsMatter) { run.push(next); j += 1; continue; }
      if (isNumber(next) && /^\d{1,3}$/.test(next.text) && !(after && joined(next, after) && /^(?:people|clients|accounts|projects|programmes?|deals|k|m)$/.test(after.lower))) { run.push(next); j += 1; break; }
      const bridges = after && joined(next, after) && content(after)
        && (next.text === '&'
          || (next.lower === 'of' && OF_HEADS.has(last.lower)));
      if (!bridges) break;
      run.push(next, after);
      j += 2;
    }
    const before = tokens.slice(0, i);
    i = j;
    const candidate = scoreRun(run, before, tokens[j + 1], text, capsMatter);
    if (candidate) candidates.push(candidate);
  }

  const best = candidates.reduce<Candidate | null>((top, c) => (!top || c.score > top.score ? c : top), null);
  if (!best) return afterCue(text);
  // An unknown lower-case word is only trusted when something points at it, or when it is all there is.
  if (!best.cued && !best.theme && !best.caps && candidates.length > 1) return null;
  return { text: best.text, type: best.type };
}

/**
 * "interview at whole foods", "selling to first horizon": every word is an ordinary one, but the place it stands in is where a name goes.
 * Last resort, for when nothing else in the sentence looks like a name.
 */
function afterCue(text: string): { text: string; type: null } | null {
  const why = new RegExp(`\\b(?:why|how) is (${COMPANY_ALONE})\\b`, 'i').exec(text);
  if (why) return { text: why[1], type: null };
  const found = /\b(?:(?:interview(?:ing)?|job|role|position|offer|work(?:ing)?|meeting|call) (?:at|with|from)|(?:sell(?:ing)?|pitch(?:ing)?|present(?:ing)?) to) (?:the )?([\p{L}&'-]+(?: [\p{L}&'-]+){0,2}?)(?=$|[,.;?!]| (?:about|on|for|to|in|next|this|and|regarding)\b)/iu.exec(text);
  const words = found?.[1].split(' ') ?? [];
  const generic = (w: string) => NOT_A_NAME.has(w) || SENTENCE.has(w) || FUNCTION_WORD.test(w) || HARD_BEFORE_NAME.has(w)
    || /^(?:some|any|every|all|each|other|another|more|many|few|people|person|compan(?:y|ies)|firms?|business|organi[sz]ation|vendors?|suppliers?|partners?|rivals?|peers|buyers?|candidates?|staff|sectors?|industry|markets?|leaders?|execs?|executive|boss|ceo|cfo|cio|cto|coo|procurement|sourcing|sales|hiring|employees?|subscribers?|applicant|interviewer|sellers?|heads?|lead)$/.test(w);
  if (words.length === 0 || generic(low(words[0])) || generic(low(words.at(-1)!)) || (words.length === 1 && SUFFIX.has(low(words[0])))) return null;
  return { text: found![1], type: null };
}

function scoreRun(full: Token[], before: Token[], next: Token | undefined, text: string, capsMatter: boolean): Candidate | null {
  let run = full;
  const prev = [...before].reverse().find((t) => !/^(?:the|a|an|our|my|your|their|this|that|new|key|big|major|strategic)$/.test(t.lower));
  const adjacent = prev && /^[\s\p{L}'"]*$/u.test(text.slice(prev.end, run[0].index)) ? prev : undefined;
  const demandCue = /(?:demand|appetite|interest|need|market|skills?|talent|adoption|hiring|supply|shortage|roles?)\s+(?:for|in|of)\s+(?:the\s+)?$/i.test(text.slice(0, run[0].index));

  while (run.length > 1 && !run[run.length - 1].cap && isLooseVerb(run[run.length - 1])) run = run.slice(0, -1);
  let type = typeOfRun(run);
  const caps = capsMatter && run.some((t) => t.cap);
  if (caps && !type && !demandCue) {
    const from = run.findIndex((t) => t.cap);
    let to = run.length - 1;
    while (to > from && !run[to].cap && !SUFFIX.has(run[to].lower) && !/^\d+$/.test(run[to].text)) to -= 1;
    run = run.slice(from, to + 1);
    type = typeOfRun(run);
  }
  if (!caps && !type && !demandCue) {
    // A theme inside a loose lower-case run is the reliable part ("cloud chatter").
    const theme = run.find((t) => t.theme);
    const nameLike = run.length > 1 && (SUFFIX.has(run[run.length - 1].lower) || run[run.length - 1].theme === 'sector');
    if (theme && !nameLike) { run = [theme]; type = theme.theme; }
    else if (theme === undefined || nameLike) run = run.slice(0, 5);
  }
  if (demandCue && !type) type = /(?:skills?|talent|hiring|supply|shortage|roles?)\s+(?:for|in|of)\s+(?:the\s+)?$/i.test(text.slice(0, run[0].index)) ? 'capability' : 'offering';

  const isTheme = run.some((t) => t.theme) && type !== null;
  const cue = adjacent?.lower;
  const appositive = cue !== undefined && HARD_BEFORE_NAME.has(cue);
  const cued = demandCue || appositive || (cue !== undefined && (STRONG_CUE.has(cue) || CUE.has(cue) || VERB_CUE.has(cue)))
    || run[run.length - 1].possessive || (!!next && /^(?:is|has|will|are|qbr|renewal|account|contract|leadership)$/.test(next.lower))
    || (!!next && /^(?:and|vs|versus)$/.test(next.lower) && /\b(?:compar|vs\b|versus|between)/i.test(text));
  if (!caps && run.every(isLooseVerb)) return null;
  // "with a large bank" describes an account without naming it.
  if (!type && run.length === 1 && (caps ? /^(?:group|holdings|company|co|inc|corp|corporation|ltd|limited|llc|plc)$/.test(run[0].lower) : SUFFIX.has(run[0].lower))) return null;
  // "Quantify exposure": a capital that only marks the start of the sentence, running into ordinary words.
  const opensSentence = before.length === 0 || /[.?!]\s*$/.test(text.slice(0, run[0].index));
  if (caps && opensSentence && run.length === 1 && full.length > 1 && !isTheme && /^\p{Lu}\p{Ll}+$/u.test(run[0].text)) return null;

  const first = run[0];
  let last = run[run.length - 1];
  let name = text.slice(first.index, last.end);
  if (last.possessive) name = name.slice(0, last.index - first.index) + last.text;
  const topic = next && !last.possessive && /^(?:regulations?|rules|directives?|legislation|laws?)$/.test(next.lower) && /^\s*$/.test(text.slice(last.end, next.index));
  if (topic && type !== 'regulation' && type !== 'competitor' && (isTheme || !caps)) {
    last = next;
    name = text.slice(first.index, last.end);
    type = 'regulation';
  }
  if (name.length < 2 || name.length > 120 || !/\p{L}/u.test(name)) return null;

  let score = 0;
  // "the Aviva RFP" and "the Nestle account" name the account outright, whoever else is mentioned.
  if (next && /^(?:account|rfp|deal|contract|renewal|qbr|programme|program|bid)$/.test(next.lower) && /^\s*$/.test(text.slice(last.end, next.index))) score += 3;
  if (caps && type !== 'geography') score += 3;
  if (appositive) score += 4;
  if (demandCue) score += 4;
  else if (cue && STRONG_CUE.has(cue)) score += 3;
  else if (cue === 'in') score += 1;
  else if (cued) score += 2;
  if (type === 'geography') score -= 2;
  if (type === 'regulation') score += 3;
  if (isTheme && type !== 'geography') score += 1;
  const competitorHint = appositive && /^(?:competitor|rival|incumbent)$/.test(cue ?? '');
  return { text: name, score, type: competitorHint ? 'competitor' : type, index: first.index, cued, theme: isTheme, caps };
}

/** What a general word adds is only an angle: "cloud demand" is still about cloud. */
const ANGLE = /^(?:news|outlook|overview|industry|sector|market|markets|trends?|growth|demand|risks?|20\d\d)$/i;
const contentWords = (text: string) => tokenize(text).filter((t) => !t.stop && !ANGLE.test(t.lower) && /\p{L}{2,}/u.test(t.text));

/**
 * The whole subject of a line about a topic. "Safety and risk of personal AI agents for shopping" is not about AI agents in general,
 * and a page on those would answer a question nobody asked. The same goes for a question: "What should hospitals know before buying AI scribes?"
 */
export function wholeTopic(raw: string, target: string): string {
  const text = raw.normalize('NFKC').replace(/\s+/g, ' ').trim().replace(/[\s?.!,;:]+$/, '');
  const said = contentWords(text);
  if (!/\p{L}/u.test(text) || text.length > 120) return target;
  if (!target) return said.length >= 2 && said.length + 1 >= text.split(' ').length / 4 ? text : '';
  const rest = text.replace(new RegExp(escape(target), 'i'), ' , ');
  return contentWords(rest).length > 0 ? text : target;
}
