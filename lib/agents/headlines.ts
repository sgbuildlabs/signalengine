import { isAnswerable } from './press';
import { z } from 'zod';
import { sameEvent, telling } from './same-event';
import { COMPANY_CUE, coreName, escaped, isLower, namePattern, phrase, plain, safeUrl } from './text';

/**
 * News headlines from GDELT. It allows one question every six seconds per address, and a hosted server shares its address with
 * strangers. The service lets any web page ask directly, so the reader's own browser asks when the server got no answer.
 */
const articleSchema = z.object({ url: z.string(), title: z.string(), seendate: z.string().optional() });
// GDELT answers {} when nothing matches.
export const articlesSchema = z.object({ articles: z.array(articleSchema).optional() });
type Article = z.infer<typeof articleSchema> & { /** Read to tell a company from an everyday word. Never shown. */ description?: string | null };
export interface Headline { title: string; url: string; date: string | null }
export interface NewsPick {
  headlines: Headline[];
  /** How many of them are clearly about the target and useful, rather than fillers. */
  good: number;
  /** The name is also an everyday word ("target", "visa"), judged from how these stories use it. */
  everyday: boolean;
}

const NEWS_DAYS = 30;
const MAX_HEADLINES = 5;
/** From this score a story is about the target and useful. */
const GOOD = 3;
/** Stories just below GOOD only fill the list up to this many. */
const FILL_TO = 3;
/** The same event is rarely reported more than this many days apart. */
const SAME_EVENT_MS = 4 * 86_400_000;

/** Offers to shoppers, not news about the seller. A plain "deal" may be a merger, and "Black Friday sales" may be results. */
const SHOPPING = /(?<!\w)(?:on sale (?:for|now|at)|save (?:up to )?(?:[$£€]\s?\d|\d+%)|(?:up to )?\d+% off\b(?! (?:its|their|the|high|peak|record))|[$£€]\d+ off|(?:boxing day|black friday|cyber monday|prime day|christmas|holiday) deals?|best [\w\s'’-]{0,30}deals|(?:promo|discount|coupon) codes?|^the [£$€]\d+(?:\.\d\d)?\s)/i;
/** Law-firm adverts, tips for private investors and automatic notices. None of them says what the organisation is doing. */
const ADVERT = new RegExp([
  '\\bcagr\\b', 'market (?:size|to reach)\\b',
  'class action (?:lawsuit )?(?:deadline|alert|reminder)', 'law firm, encourages', 'law offices? of', 'secure counsel', 'investor counsel', '(?:lead plaintiff|shareholder alert|investor alert)', 'reminds? (?:\\S+ )?(?:investors|shareholders)',
  'price targets?', 'target price', '(?:rating|stock) (?:up|down)grade', "i['’]m (?:up|down)grading", '(?:strong )?momentum stock', 'final trades?', 'jim cramer', 'top analyst', 'better buy', 'no-brainer', 'shareholders should(?:n[\'’]t| not)?', 'time to (?:buy|sell)', '(?:should you|stocks? to|why to|reasons to) (?:buy|sell|watch)', 'buy(?:ing)? the (?:dip|stock)', '(?:a|strong|screaming) buy\\b(?!out)',
  'investor attention', 'what investors (?:need|should)', 'what you should know', '\\$[\\d,]+ invested in\\b', 'would be worth', 'dividend (?:yield|stocks?)', '(?:for|with) dividends', 'undervalued', 'overvalued', '(?:discounted|attractive|rich|cheap|stretched) valuation', 'valuation (?:looks|remains|is)\\b', 'stacks? up against', 'stocks (?:to|that|crashed)\\b', 'stock picks?', "stock .*what['’]s going on", 'can (?:it|they) rebound', 'growth opportunity', '\\bstocks?\\b.* vs\\.? ', ' vs\\.? .*\\bstocks?\\b', ': buy the\\b',
  '[\\d,]{3,} shares (?:of|in)\\b', 'shares (?:sold|bought|acquired) by', '(?:new|its) (?:position|holdings?) in', '(?:rep|sen)\\. .*(?:selling|buying) up to', 'insider (?:selling|buying|sold|bought)',
  'among hedge funds', 'history says', 'stock could', 'stock (?:just )?(?:did|made) something', "here['’]s what came next",
  '(?:stock|share)holder alert', 'investigat(?:es|ing|ion).{0,20} potential claims', 'on behalf of .{0,40}(?:investors|(?:share|stock)holders)', 'encourages (?:all )?investors', 'who suffered losses', 'class action claims', 'opportunity to lead', '(?:maintains|reiterates|reaffirms) (?:its )?(?:a )?(?:buy|hold|sell|neutral|overweight|outperform)\\b', '(?:raises|lowers|cuts) price forecast', '(?:buy|hold|sell|neutral|outperform|overweight) rating', '(?:resets?|revises?|revamps?) .{0,40}(?:stock|share) (?:forecast|price)', "['’]?uninvestable", 'yielding dividend', '(?:etf|fund) declares', 'among (?:\\S+ ){0,2}anchor investors', 'market (?:size|growth|share), .*\\b(?:trends|cagr)',
  'headlines for the week', 'CVE-\\d{4}',
].join('|'), 'i');
/** Help, reviews, lists and lab work: fine reading, but not news. */
const NOT_NEWS = /^(?:letters?:|i (?:automated|built|made|tried)\b|.*\((?:19|20)\d\d\)$|.*\btwitter (?:review|reacts)|.*\buse this\b|how (?:to|do|can)\b|reviews?\b|(?:the )?(?:\d+ )?(?:best|top)\b|.*\b(?:top|best) \d+\b.*\branked\b|the world top \d+|\d+ (?:[\p{L}'’-]+ ){0,4}(?:ways|things|reasons|tips|chains|places)\b|what to watch|(?:building|creat(?:e|ing)|pars(?:e|ing)|securing|setting up|using|writing|deploy(?:ing)?) (?:an? )?.*\b(?:apex|api|app|widget|exports?|agents? with|python|node\.js|sql\w*)\b|frontiers \|)|\b(?:tutorial|step[- ]by[- ]step|hands-on|unboxing|cheat sheet|recipes?|quiz|crossword|node\.js|sqlite|mediation model|systematic review)\b/iu;
const CLICKBAIT = /\b(?:check the map|before you buy|you still have options|need to know|you should|surprising|blunt message|a peek inside|what it means for you|timely move|spills? the beans|going viral|trolls?|here['’]s (?:why|how|what))\b/i;
/** Crime, accidents and show business, where a theme is only the setting. */
const INCIDENTAL = /\b(?:shooting|gunm[ae]n|gang|stabb\w+|police|murder\w*|ran into|crash(?:es|ed)? into|director|movies?|films?|actor|celebrit\w+|most popular stories)\b/i;

/**
 * What part the name plays. A name and a business word in one title are not enough: "Visa executive says hotel won't pay for lost jewelry".
 * Each entry is tried right after the name and says that the story is about somebody or something else.
 */
const PERSON = '(?:executive|exec|employee|worker|engineer|manager|driver|pilot|passenger|customer|shopper|user|owner|fan|intern|barista|consultant|analyst|economist|strategist|researcher|recruiter|alum(?:nus)?|veteran|dealer)';
/** "Passenger numbers" and "driver strike" are the business, not a passenger or a driver. */
const MEASURED = '(?! (?:\\S+ )?(?:rules?|traffic|demand|numbers?|counts?|services?|data|details|records|information|growth|spending|experience|jets?|planes?|cars?|vehicles?|trains?|safety|pric\\w+|protection|complaints|confidence|bases?|loans?|deposits|charges|bookings|fees|pay|wages|visas?|deaths|locations?|accounts|group|assistance|relations|returns|strikes?|unions?|contracts?)\\b)';
const NOT_THE_SUBJECT_AFTER = [
  // One person who works there or shops there, unless the company or a court acts on it.
  new RegExp(`^(?:['’]s?)?(?: \\p{L}+)? ${PERSON}(?:['’]s)?(?= )${MEASURED}`, 'iu'),
  /^[- ](?:backed|owned|inspired|style|themed|like|focused|alumni|sponsored)\b/i,
  // The source of a number, not the news.
  /^(?:['’]s?)? (?:[\p{L}-]+ ){0,2}(?:data|survey|study|poll|index|economists?|analysts?|strategists?|researchers)(?::| (?:shows?|says?|finds?|exposes?|reveals?|sees?|warns?|expects?|predicts?|suggests?))/iu,
  // One machine or one shop: "Airbus A321 diverts", "Walmart parking lot".
  /^ (?:[A-Z]?\d[\w-]*|[A-Z]\d+\w*|jet|plane|flight|truck|car|suv|van|store|parking lot|gift cards?)\b.*\b(?:diverts?|diverted|makes emergency|emergency landing|lands safely|crash(?:es|ed)?|catches fire|robbed|evacuated|shooting|stabbing|ornament)\b/i,
];
const FORMER = /\b(?:former|ex|retired|laid-off)[- ]$/i;

/** One person's trouble with the company, however big the sum. Many people's is news. */
const ANECDOTE = new RegExp(`\\b(?:(?:an? |one )?(?:passenger|travell?er|customer|shopper|diner|guest|driver|user|man|woman|mom|mum|dad|couple|grandmother|teen|student|retiree|tiktoker|influencer)(?:['’]s)?${MEASURED}|an? (?:\\S+ )?(?:family|owner)|i|my|me)\\b`, 'i');
/** Nobody dealing with the organisation would want to miss this, whoever the title opens with and however it is dressed. */
const GRAVE = new RegExp(`\\b(?:${[
  'lay(?:s|ing)? ?-?offs?', 'laid off', '(?:cuts?|cutting|slash\\w*|eliminat\\w+|axes?) .{0,24}(?:jobs|roles|staff|workers|positions)', 'job cuts', '(?:on|call|calls|over|union) strike', 'strik(?:e|es|ing) (?:over|hits?|at|by|vote)', 'walk-?outs?', 'union\\w*',
  'bankrupt\\w*', 'insolven\\w+', 'chapter (?:7|11|15)', '(?:in|into|enters?) administration', 'liquidat\\w+', 'defaults? on', 'collaps(?:es?|ed|ing)', 'ceases?', 'nationali[sz]\\w+', 'bailout', 'rescue',
  'data (?:stolen|leaked|hacked|breach\\w*|exposed)', 'stolen in', 'breach\\w*', 'hack(?:ed|ers)', 'cyber-?attack\\w*', 'ransomware',
  'fraud', 'brib\\w+', 'corruption', 'on trial', 'charged (?:with|in|over)', 'pleads? guilty', 'convicted', 'sentenced', 'jury', 'verdict', 'class action', 'su(?:es|ed|ing)', 'lawsuits?', 'settle(?:s|d|ment)', 'fin(?:es|ed)', '\\S+ fine', 'antitrust', 'probe[sd]?', 'investigat\\w+', 'regulators?', 'testif\\w+', 'senate',
  '(?:plane|jet|train) crash', '(?:plant|factory|mill) .{0,20}closed', 'shortages?', 'recall(?:s|ed|ing)?', 'deaths?', 'killed', 'fatal', 'halt(?:s|ed)?', 'ipo', 'merg(?:er|es)', 'takeover', 'acqui(?:res?|red|sition)', 'resign\\w*', 'steps? down', 'ousted',
].join('|')})\\b`, 'i');
/** The share price moved. What moved it may be news, and then there is a report of that. */
const PRICE_MOVE = /(?<!market )\b(?:stock|shares?)\b.{0,40}\b(?:ris\w+|rose|falls?|fell|slid\w*|slips?|slipped|jump\w*|climb\w*|gains?|drops?|dropped|sinks?|surg\w+|soar\w*|tumbl\w+|hits?|down|up|higher|lower|rally|rallies|outperform\w*|underperform\w*|best-performing|worst-performing)\b|\b(?:best|worst)-performing\b.*\bstocks?\b|\bstocks? (?:to|on)\b/i;
const CAUSE = /\b(?:after|as|on|amid|following)\b.*\b(?:forecast|guidance|outlook|results|earnings|profits?|probe|investigation|recall|lawsuit|ruling|resign\w*|breach|merger|takeover|deal)\b/i;
/** Opening hours, buyback notices and lists where the name is one of many. */
const ROUTINE = /\b(?:(?:is|are) .{2,30} open (?:on|today)|holiday hours|(?:christmas|new year['’]?s?|thanksgiving|holiday|easter)(?: (?:eve|day))?.{0,30}\b(?:hours|open|closed|closing|schedule)|(?:hours|open|closed|closing|schedule)\b.{0,30}\b(?:christmas|new year['’]?s?|thanksgiving|holiday|easter)|transactions? in own shares|own shares|shares for cancell?ation|total voting rights|full list|and more\b|director\/pdmr|form 8\.3|ex-dividend|stock price,? (?:news|quote)|gf score|(?:etfs?|insiders?|funds?) (?:bought|sold)|(?:controller|director|officer|insider|c[eft]o|president|evp|svp) (?:\S+ ){0,4}(?:sells|sold|buys|bought) (?:nearly |about |over |more than )?\$?[\d.,]+\w* (?:\w+ ){0,3}(?:stock|shares)|(?:stock )?rating (?:reaffirmed|reiterated|maintained))\b/i;
/** Promises something without saying it. */
const TEASER = /\b(?:(?:an?|another|one|new) (?:\S+ ){0,3}(?:problem|challenge|catch|threat|surprise|twist|secret|reason|trick|hack)\b(?! (?:from|by|of|over|to) )|big .{0,20}surprise|says it all|won['’]t believe|(?:is|are) changing how|actually works?\b|what it (?:means|costs)|what (?:happens|we know)|raises (?:a )?red flag)\b/i;
/** The columnist's word on it, not an event. */
const OPINION = /^(?:why|opinion|comment|editorial|letters?|column|viewpoint|the case (?:for|against)|in defen[cs]e of|i\b|we\b|let['’]s\b|is\b|are\b|can\b|could\b|should\b|will\b|does\b|do\b)|\b(?:whatever .* say|are a tax on|deserves?|ought to|must (?:stop|learn|do)|my (?:favou?rite|experience|review))\b/i;

/** What someone about to deal with an organisation would want to hear of. */
const EVENT = new RegExp(`\\b(?:${[
  'results', 'earnings', 'revenues?', 'profits?', 'loss(?:es)?', 'sales', 'gr(?:ow(?:s|ing|th)?|ew)', 'ris(?:es?|ing)', 'rose', 'falls?', 'fell', 'falling', 'jump(?:s|ed)?', 'surg\\w+', 'declin\\w+', 'drop(?:s|ped)?', 'forecasts?', 'guidance', 'outlook', 'turnaround', 'buybacks?', 'dividend (?:cut|hike|increase)', 'debt', 'bankrupt\\w*', 'costs?', 'prices?', 'slump\\w*', 'fee',
  'lay(?:s|ing)? ?-?offs?', 'laid off', 'jobs?', 'hir(?:es?|ing)', 'offshoring', 'workforce', 'strikes?', 'union\\w*', 'pay', 'approv\\w+',
  '(?:hit|slapped) with', 'chapter 11', 'files? for', 'ceas(?:es?|ed)', 'collaps\\w+', 'defaults?', 'liquidat\\w+', 'insolven\\w+', 'nationali[sz]\\w+', 'ends?', 'ended', 'delay(?:s|ed)', 'scraps?', 'abandon\\w*', 'drops?', 'fires', 'guilty', 'trial', 'charged', 'crash\\w*', 'market share', 'close', 'pauses?', 'exits?', 'enters?', 'quits?', 'leav(?:es|ing)', 'returns? to', 'picks?', 'elevat\\w+', 'promot(?:es|ed)', 'joins as', 'boosts?', 'outages?', 'failure', 'relief', 'considers?', 'listing', 'expects?', 'targets?', 'adding', 'stranded', 'cancel\\w*', 'spending', 'offline', 'softens?', 'waters? down', 'spends?', 'passes', 'rules', '(?:vacanc|delinquenc)\\w+', 'distress', 'late', 'deepens?', 'record', 'leasing', 'convert', 'deliver\\w+', 'capacity', 'production', 'output', 'impos\\w+', 'sets', 'seals?', 'signs?', 'signed', 'tighten\\w*', 'eases?', 'refund\\w*', 'ratif\\w+', 'jobless', 'fine (?:of|over|for)', 'penalt(?:y|ies)', 'halts?', 'output', 'duty', 'duties', 'curbs?', 'permits?', 'cleared', 'collective', 'surcharge', 'acquisition', 'mass production', '(?:new|next|interim|former) (?:ceo|cfo|chief|boss|chair\\w*)', 'appoint\\w*', 'names', 'resign\\w*', 'steps? down', 'retir(?:es?|ing)', 'succe(?:ed|ssor)\\w*', 'oust\\w*',
  'acqui(?:re|res|red|ring|sitions?)', 'merg\\w+', 'takeover', 'buy(?:s|ing|out)?', 'bought', 'sells?', 'spin-?offs?', 'deals?', 'stakes?', 'partner(?:s|ship|ships)?', 'collaborat\\w+', 'tie-?up', 'joint venture', 'invest(?:s|ed|ing|ments?)?', 'funding', 'raises?', 'ipo', 'contracts?', 'orders?', 'bids?', 'rights',
  'sue[sd]?', 'suing', 'lawsuits?', 'courts?', 'judge', 'settle(?:s|d|ment)?', 'claims? against', 'probes?', 'investigat\\w+', 'summon\\w*', 'regulat\\w+', 'fin(?:es|ed)', 'antitrust', 'fraud', 'tax(?:es)?', 'patents?', 'bans?', 'licen[cs]es?', 'senate', 'congress', 'ministry', 'minister', 'government', 'scrutiny', 'memo',
  'recalls?', 'breach\\w*', 'hack\\w*', 'cyber-?attack\\w*', 'ransomware', 'outages?', 'warn(?:s|ed|ing)?', 'leaks?', 'incident', 'shortages?', 'halt(?:s|ed)?', 'suspend\\w*',
  'launch(?:es|ed|ing)?', 'unveil\\w*', 'introduc(?:es|ed)', 'opens?', 'open(?:ed|ing) (?:an? |its |new )', 'clos(?:es|ures?|ing)', 'shut(?:s|ting)?', 'plants?', 'factor(?:y|ies)', 'expan(?:d|ds|ding|ded|sion)', 'restructur\\w*', 'revamp\\w*', 'overhaul\\w*', 'strateg(?:y|ic)', 'plans?', 'pushe?s?', 'moves? to', 'cuts?', 'double[sd]?', 'refranchis\\w+',
].join('|')})\\b`, 'i');
/** What a theme's news is about when it concerns business or the state. */
const POLICY = /\b(?:laws?|bill|rules?|act|penalt(?:y|ies)|enforce\w*|complian\w+|rebates?|subsid(?:y|ies)|trade|tariffs?|econom(?:y|ic)|markets?|industry|demand|supply|rates?|exports|imports|chargers?|charging|lawmakers|trump|eu|china|threat|billion|million|\d+%)\b/i;

/** Words after a name that show the name is acting or belongs to a company: "Target CEO", "Block lays off", "Gap shares". */
const COMPANY_NOUN = 'ceo|cfo|coo|cto|chief|chair(?:man|woman)?|boss|exec(?:utive)?s?|president|board|stock|shares|shareholders|investors|stores?|employees|earnings|quarterly|results|layoffs|unit|subsidiary|spokes\\w+|headquarters|hq|plant|factory|data breach|lawsuit|dealers?|jet';
const COMPANY_VERB = 'fined|expects|considers|notifies|strengthens|snaps up|forecasts|approves|approved|halts|halted|resumes|scraps|signs|signed|trims|lifts|names|completes|shuts|exits|agreed|takes (?:fid|over|stake|aim|legal)|wields|says?|said|sues?|sued|agrees?|agreed|raises?|raised|cuts|cutting|slashes|lays? off|laying off|laid off|eliminat(?:es|ed)|hires?|names|named|appoints?|taps|launch(?:es|ed)|unveils?|unveiled|announces?|announced|reports?|reported|posts|posted|beats?|misses|missed|acquires?|acquired|buys|bought|sells|sold|invests?|partners|teams up|expands?|warns?|warned|recalls?|recalled|settles?|settled|wins|won|loses|lost|faces|faced|plans|planned|seeks|sought|eyes|offers|makes|made|moves|adds|reverses?|withdraws|withdrew|closes in|to (?:cut|buy|acquire|close|open|sell|lay|launch|pay|invest|hire|raise|expand|build|spend|report|settle|stop|begin|start|add|offer)|(?:opens?|opened|clos(?:es|ed|ing)|shuts?) .*(?:stores?|plants?|offices?|warehouses?|locations?|cent(?:er|re)s?|hub)';
const FOLLOWED = new RegExp(`^(?:,? (?:${COMPANY_NOUN}|${COMPANY_VERB})\\b)`, 'i');
/** Two subjects take the plain verb: "Walmart and Target cut prices". */
const PLURAL_VERB = /^ (?:cut|raise|launch|say|sue|agree|report|warn|expand|buy|sell|settle|plan|face|invest|recall|close|open)\b/i;
/** What may stand before an everyday word used as a company name. "Price Target", "the visa" and "to block" fail this. */
const NAME_PLACE = /(?:^|[:;,.!?–—|"“”‘'’(-]\s*|\b(?:as|at|after|before|by|for|from|with|why|how|and|or|against|when|while|if|says|that|than|over|ex|former|inside|retailer|giant|chain|fintech)\s+)$/i;
/** Things done to a company rather than to a word: "EU fines Meta". */
const ACTED_ON = /\b(?:fines?|fined|sues?|sued|suing|accuses?|joins|probes|investigates|backs|cap on)\s+$/i;
/** Words that turn the name into somebody else's: "Toyota Center", "Ford Foundation", "Coca-Cola Europacific Partners". */
const OTHERS = /^(?:\s+[\p{Lu}\d][\p{L}\p{N}.&-]*){0,2}\s+(?:Center|Centre|Arena|Stadium|Field|Park|Foundation|Partners|Shipping|University|College|Hospital|Racing|Dental|Zero|Date|Waiver|Bulletin|A\.S\.|S\.A\.|Bhd|Berhad|Tbk)(?![\p{L}\p{N}])/u;
/** "GE Vernova:" or "GE Vernova’s": the longer name is the subject. */
const LONGER_NAME = /^\s+\p{Lu}[\p{L}\p{N}-]+(?:\s+\p{Lu}[\p{L}\p{N}-]+)?(?::|['’]s?\s)/u;
const LONGER_TICKER = /^(?!\s+(?:Class|Group|Holdings?|Inc|Corp|Co|Ltd|PLC|AG|SA|SE|NV)\b)(?:\s+\p{Lu}[\p{L}\p{N}&-]*){1,2}\s+\((?:[A-Z]{2,}[A-Za-z]*:\s?)?([A-Z]{1,5})\)/u;
/** Listed separately since the group was split, and in the news far more. */
const SPLIT_OFF = /^\s+(?:Vernova|Health ?Care)\b/;
/** Code and social posts, share tips, automatic stock notes, paid market reports, claims leads, satire and machine-written articles. */
const NOT_PRESS = /^(?:www\.|m\.)?(?:github\.com|gitlab\.com|dev\.to|medium\.com|reddit\.com|facebook\.com|instagram\.com|linkedin\.com|youtube\.com|tiktok\.com|x\.com|quora\.com|247wallst\.com|fool\.com|simplywall\.st|gurufocus\.com|zacks\.com|tipranks\.com|moomoo\.com|marketbeat\.com|openpr\.com|arizton\.com|econotimes\.com|claimmoney\.com|lawyersandsettlements\.com|energycosts\.co\.uk|foodworldnews\.com|fourweekmba\.com|ad-hoc-news\.de|postlaboreconomics\.com|wireread\.com|vetau24h\.com|fazzler\.com|saudipress\.com)$/;
/** Words that complete a company's own name rather than start another: "Ford Motor", "Meta Platforms". */
const OWN_WORDS = 'Mexican Grill|Air ?lines?|Airways|Motors?|Surgical|Technolog(?:y|ies)|Pharmaceuticals?|Aerospace|Energy|Foods|Brands|Stores|Financial|Platforms|Networks|Systems|Semiconductors?|Electronics|Wholesale|Communications';
/**
 * "GE Vernova raises", "Citi Trends names": a capitalised word between the name and a verb makes a longer name, mostly somebody else's.
 * The verb is in small letters, so a Title Case Headline, where capitals say nothing, never matches. "Ford Europe" and "Google Cloud" are still them.
 */
const LONGER_SUBJECT = new RegExp(`^\\s+(?!(?:${OWN_WORDS}|Inc|Corp|Corporation|Co|Company|Group|Holdings|Ltd|PLC|LLC|AG|SA|SE|NV|CEO|CFO|COO|CTO|Chief|Chair\\w*|President|Cloud|Web|America|Canada|Mexico|Brazil|Europe|Germany|France|India|China|Japan|Korea|Australia|Africa|Asia|International|Global|North|South|UK|U\\.?S\\.?|(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day)\\b)\\p{Lu}[\\p{L}\\p{N}&-]+(?:\\s+\\p{Lu}[\\p{L}\\p{N}&-]+)?\\s+(?:${COMPANY_NOUN}|${COMPANY_VERB})\\b`, 'u');
/** A capitalised word right before the name: "Doug Ford", "Trader Joe’s Pizza". */
const CAPITAL_BEFORE = /(?:^|[\s“"‘'(])(\p{Lu}[\p{L}\p{N}.&-]*)\s+$/u;
/** Words that stand before a name without being part of it, capitalised because they open the headline or are a place. */
const LEADS_IN = /^(?:an?|the|as|at|after|before|by|for|from|with|without|why|how|what|when|where|who|which|and|or|but|not|no|against|while|if|says|that|than|over|under|former|inside|in|on|of|to|via|can|could|will|would|should|is|are|was|does|do|did|has|have|had|may|might|must|more|most|like|unlike|since|despite|amid|because|even|now|new|big|exclusive|breaking|watch|meet|report|update|retailer|giant|chain|grocer|lender|insurer|bank|airline|carrier|utility|brewer|fintech|startup|rival|\w+maker|US|U\.S\.|UK|U\.K\.|EU|American|Canadian|European|British|German|French|Dutch|Swiss|Indian|Japanese|Chinese|Korean)$/i;
/** Places, not companies, have these: "Amazon deforestation falls". */
const NATURE = /^\s+(?:deforestation|rain ?forest|river|basin|jungle|forests?|tribes?|(?:wild)?fires (?:rise|rose|rage|spread|burn|surge|jump|fall|fell|in))\b/i;
/** Company names that are also everyday words, or an index. Papers write them with a capital in both senses, so the reply alone cannot tell. */
const ORDINARY = /^(?:target|visa|gap|block|match|signal|chase|shell|snap|box|unity|progressive|toast|square|dow)$/i;
/** Second words that people leave out: "Delta" for Delta Air Lines. Not after a first word that says nothing by itself. A word with capitals inside, as in JPMorgan Chase, always does. */
const SHORTENS = new RegExp(`^(?!(?:American|National|United States|Citizens|Regions|Republic|Cincinnati|Southern|Western|Eastern|Northern|Pacific|Universal|Premier|Zebra|General|First|International|Global|Applied|Advanced)\\s)([\\p{L}\\p{N}]{2,})\\s+(?:${OWN_WORDS})\\b`, 'iu');
/** The initials a name goes by: "J&J", "BofA", and "GM" when the shares trade under them. */
function initialsOf(core: string, ticker?: string): string | null {
  const words = core.split(/\s+/).map((w) => (/^(?:and|&)$/i.test(w) ? '&' : /^of$/i.test(w) ? 'of' : w[0].toUpperCase()));
  const short = words.join('');
  return words.length > 1 && (/^\p{L}&\p{L}$|^\p{L}of\p{L}$/u.test(short) || (short.length > 1 && short === ticker?.toUpperCase())) ? short : null;
}
const UNUSUAL = /^(\p{Lu}+\p{Ll}+\p{Lu}\p{L}*|\p{Lu}{2,}\p{Ll}\p{L}*)\s/u;

/** "20261210T000000Z" or "20261210000000" -> epoch ms */
export function parseGdeltDate(s: string): number {
  const m = /^(\d{4})(\d{2})(\d{2})T?(\d{2})?(\d{2})?(\d{2})?Z?$/.exec(s);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)) : NaN;
}

/** Letters, digits and hyphens only: colons, brackets and signs are query operators. Single words must stay unquoted. */
export function gdeltQuery(name: string): string | null {
  const words = phrase(name).replace(/[^\p{L}\p{N}-]+/gu, ' ').replace(/(^|\s)-+|-+(?=\s|$)/g, '$1').trim().replace(/\s+/g, ' ');
  if (words.length < 2) return null;
  return /[\s-]/.test(words) || /^(or|and|not)$/i.test(words) ? `"${words}"` : words;
}

/** null when the name is too short to search for. */
export function headlinesUrl(name: string, ticker?: string): string | null {
  const query = gdeltQuery(newsPhrase(name, ticker));
  return query && `https://api.gdeltproject.org/api/v2/doc/doc?${new URLSearchParams({ query: `${query} sourcelang:english`, format: 'json', mode: 'artlist', timespan: `${NEWS_DAYS}d`, maxrecords: '50', sort: 'hybridrel' })}`;
}

/** The headline as published, without the outlet's name at the end: the page shows the source next to it. GDELT also puts spaces around punctuation. */
const readable = (s: string) => s.replace(/\s+/g, ' ').replace(/^(?:exclusive|breaking(?: news)?|update|watch) \| /i, '')
  // A page title goes on with the site's sections: "Infosys wins deal | Company News | Example Standard", "... — TradingView News", "... (TGT:NYSE)".
  .replace(/^((?:\S+ ){3,}?\S+) \| .*$/, '$1').replace(/ [—–-] (?:[\p{Lu}\d][\p{L}\p{N}.&]* ){1,3}(?:News|Finance|Newsroom|Magazine|Times|Journal)$/u, '')
  // "48 - year - old", "Third - Party", "10, 000", "( UNH )", "# 22"
  .replace(/(?<![\p{L}\p{N}])(\d+|\p{L}+) - (year|day|month|week|hour|minute|old|party|quarter|digit|percent|based|led|backed|run|owned|term|time|wide|free|level|era|high|low|up|off|in|out|to|of)(?![\p{L}\p{N}])/giu, '$1-$2').replace(/-(year|month|week|day|digital) - (?=\p{L})/giu, '-$1-').replace(/\b(pre|post|non|anti|multi|co|re|ex|self|mid) - (?=\p{L})/giu, '$1-')
  .replace(/ By (?:Investing\.com|Reuters|Bloomberg|AFP)$/, '').replace(/(\d) ?, (?=\d{3}(?!\d))/g, '$1,').replace(/\( (?=\S)/g, '(').replace(/(?<=\S) \)/g, ')').replace(/# (?=\d)/g, '#').replace(/ (['’]) (?=(?:s|t|re|ve|ll|d|m)\b)/g, '$1').replace(/ (?=[.,:;!?%](?:\s|$))/g, '').replace(/\s+[|–-]\s+(?!(?:what|how|why|here)\b)[^|–-]{2,40}$/i, '')
  .replace(/(?: [–—-] [\p{L}\p{N}.&' ]{2,40})? \((?:[A-Z]{1,5}:(?:NYSE|NASDAQ)|(?:NYSE|NASDAQ): ?[A-Z.]{1,5})\)$/iu, (tail) => (/^ [–—-]/.test(tail) || /:(?:NYSE|NASDAQ)\)$/i.test(tail) ? '' : tail)).trim();

/** Capitals mean something only in a headline written like a sentence. */
function isSentence(title: string): boolean {
  const words = (title.match(/[\p{L}’'-]{4,}/gu) ?? []).slice(1).filter((w) => !/^(?:with|from|into|over|after|amid|than|that|will|this|their)$/i.test(w));
  return words.filter(isLower).length * 2 >= words.length;
}

/** How much the title is about the name, from -2 to 3. undefined = not at all, or it is part of somebody else's name. strict: the name needs a company context. known: the summary confirms the company. */
function mentionScore(title: string, pattern: RegExp, strict: boolean, known: boolean, stranger?: RegExp, ticker?: string, unit = false): number | undefined {
  const scores = [...title.matchAll(pattern)].flatMap((m) => {
    const before = title.slice(0, m.index);
    const after = title.slice(m.index + m[0].length);
    const possessive = /^['’]s?(?!\p{L})/u.test(after);
    const followed = FOLLOWED.test(after) || (/\band\s+$/i.test(before) && PLURAL_VERB.test(after));
    const cue = COMPANY_CUE.test(after);
    if (stranger?.test(after) || (/^GE$/.test(m[0]) && SPLIT_OFF.test(after))) return [];
    const shares = LONGER_TICKER.exec(after)?.[1];
    if (shares && shares !== ticker?.toUpperCase() && !followed) return [];
    if (isLower(m[0]) || OTHERS.test(after) || NATURE.test(after) || (!followed && !cue && !unit && (LONGER_NAME.test(after) || LONGER_SUBJECT.test(after)))) return [];
    const first = CAPITAL_BEFORE.exec(before)?.[1];
    if (first && !LEADS_IN.test(first) && isSentence(title)) return [];
    // An amount or a count: "over 3M users".
    if (/^\d/.test(m[0]) && /^ \p{Ll}/u.test(after) && !followed && !possessive) return [];
    if (strict && !cue && !ACTED_ON.test(before) && !(NAME_PLACE.test(before) && (followed || known))) return [];
    // "...: McKinsey" and "..., Bank of America warns" only quote the organisation.
    if (/[:–—,]\s*$/.test(before) && /^(?: (?:report|study|survey|data|analysts?|says|warns|finds|predicts))?\W*$/i.test(after)) return [-1];
    // The setting, not the subject: "a rant on Twitter", "filmed in an IKEA", "Ex-Microsoft engineer".
    if (/\b(?:(?:on|via|in an?)\s+|ex-)$/i.test(before) && !possessive && (!followed || /-$/.test(before))) return [-2];
    const wordsBefore = before.split(/\s+/).filter(Boolean).length;
    // "Court dismisses claim against X" is about X, however late the name comes.
    const place = wordsBefore <= 1 ? 2 : before.length < title.length * 0.45 || /\b(?:against|of|into|at)\s+$/i.test(before) ? 1 : 0;
    // One name in a row of three or more.
    const listed = /,\s*(?:and\s+)?$/.test(before) && /,/.test(before.slice(0, -2) + after) || (/^,\s+\p{Lu}[\p{L}\s]*,/u.test(after));
    const longer = /^ \p{Lu}\p{Ll}+/u.test(after) && !followed && !cue && /\s\p{Ll}{4,}/u.test(title);
    return [place + (followed || possessive ? 1 : 0) - (listed ? 1 : 0) - (longer ? 1 : 0)];
  });
  return scores.length > 0 ? Math.max(...scores) : undefined;
}

interface Verdict { score: number; /** Reports an event and has nothing against it. */ sound: boolean }
const NO: Verdict = { score: -9, sound: false };
/** How far the name is from being the subject: 0 when it is, 4 when the story is somebody else's. The best mention counts. */
function aside(title: string, pattern: RegExp, grave: boolean): number {
  const each = [...title.matchAll(pattern)].map((m) => {
    const before = title.slice(0, m.index);
    const after = title.slice(m.index + m[0].length);
    if (/^-/.test(after) && NOT_THE_SUBJECT_AFTER.some((p) => p.test(after))) return 4;
    // A trial of a former boss, or a probe of a crash, is about the company.
    if (!grave && (FORMER.test(before) || NOT_THE_SUBJECT_AFTER.some((p) => p.test(after)))) return 4;
    return 0;
  });
  return each.length > 0 ? Math.min(...each) : 0;
}
/** Other words for a few themes, as headlines have them. */
const ALSO: Record<string, RegExp> = {
  semiconductor: /\b(?:chips?|chipmak\w+|dram|foundr(?:y|ies)|wafers?)\b/gi,
  tariff: /\b(?:dut(?:y|ies)|lev(?:y|ies)|import tax(?:es)?|trade (?:pact|deal|war))\b/gi,
  'artificial intelligence': /\bAI\b(?!['’])/g,
  'generative ai': /\b(?:AI|GenAI|LLMs?|ChatGPT|chatbots?)\b(?!['’])/g,
  'cloud computing': /\b(?:cloud(?! (?:cover|of|over))|aws|azure|hyperscalers?|data cent(?:re|er)s?)\b/gi,
  restaurant: /\b(?:hospitality|eating out|dining out|eater(?:y|ies)|fast[- ]food|diners)\b/gi,
  'electric vehicle': /\b(?:EVs?|electric cars?|electric (?:trucks?|vans?|suvs?)|battery-electric|plug-in)\b/gi,
  'commercial real estate': /\b(?:offices? (?:market|vacanc\w+|leas\w+|towers?|space)|commercial (?:propert\w+|mortgages?|buildings?|landlords?)|warehouse (?:portfolio|leas\w+|market)|cmbs)\b/gi,
  'interest rate': /\b(?:rate (?:cuts?|hikes?|rises?|decision)|(?:cuts?|raises?|holds?|hikes?|lifts?|keeps?) .{0,12}\brates?\b|borrowing costs)\b/gi,
};
/** What a utility charges is also called a tariff. */
const OTHER_TARIFF = /\b(?:gas|electricity|power|water|energy|telecom|mobile|freight|rail|roaming|feed-in|green)\s+tariffs?\b(?!.*\b(?:trump|imports?|exports?|trade)\b)|\btariffs?\b.*\bper (?:cubic|kwh|unit|kilowatt)/i;

/** Another firm shares the first word: the summary gives its registered name, "Compass Pathways plc", and never this one alone. */
function isLongerName(title: string, about: string, pattern: RegExp): boolean {
  return [...title.matchAll(pattern)].some((m) => {
    const next = /^\s+(\p{Lu}[\p{L}\p{N}-]+)/u.exec(title.slice(m.index + m[0].length))?.[1];
    if (!next || NOT_OTHERS.test(next)) return false;
    const rest = [...about.matchAll(pattern)].map((x) => about.slice(x.index + x[0].length));
    const other = new RegExp(`^\\s+${escaped(next)}\\b`);
    return rest.length > 0 && rest.every((x) => other.test(x)) && rest.some((x) => new RegExp(`^\\s+${escaped(next)}(?:\\s+\\p{Lu}[\\p{L}-]+)?,?\\s+(?:plc|Inc|Corp|Ltd|LLC|Co|N\\.V|S\\.A)\\b`, 'iu').test(x));
  });
}

/** What may follow a company's name and still be that company. */
const NOT_OTHERS = new RegExp(`^(?:${OWN_WORDS}|Inc|Corp|Corporation|Co|Company|Group|Holdings?|Ltd|PLC|LLC|AG|SA|SE|NV|Class)$`, 'i');

/** One word and "Group" or "Holdings": the word alone is often somebody else. */
const isGroupName = (name: string, ticker?: string) => (!ticker || /^[A-Z]{4}[FY]$/.test(ticker)) && /^\S+ (?:Group|Holdings?)(?: plc)?$/i.test(name.trim());
/** What to ask a news service for: "Compass Group" in full, because other firms are called Compass, but "Ford" for Ford Motor Company. */
export const newsPhrase = (name: string, ticker?: string) => (isGroupName(name, ticker) ? name.trim().replace(/ plc$/i, '') : coreName(name));

/** "Chipotle" for Chipotle Mexican Grill, where papers use the first word alone. */
export const shortName = (name: string) => (SHORTENS.exec(coreName(name)) ?? UNUSUAL.exec(coreName(name)))?.[1];

/**
 * Scores each story for being about the target and useful to someone about to deal with it, and keeps the best telling of each.
 * Fewer stories, or none, are better than stories about something else.
 */
export function rankHeadlines(articles: Article[], name: string, company: boolean, { ticker, pressFirst = false }: { ticker?: string; /** For a search of the whole web: who published a story counts before how well it scores. */ pressFirst?: boolean } = {}): NewsPick {
  const pattern = namePattern(name, company);
  if (!pattern) return { headlines: [], good: 0, everyday: false };
  const core = coreName(name);
  const short = company ? (SHORTENS.exec(core) ?? UNUSUAL.exec(core))?.[1] : undefined;
  // Prudential plc and Prudential Financial are two firms.
  const british = /\bplc\b/i.test(name);
  const stranger = british ? new RegExp(`^\\s+(?:${OWN_WORDS})\\b`) : undefined;
  const foreignForm = british ? undefined : /^,?\s+(?:plc|PLC|AG|SE|NV|N\.V\.)(?![\p{L}\p{N}])/u;
  const initials = company ? initialsOf(core, ticker) : null;
  const initialsPattern = initials ? new RegExp(`(?<![\\p{L}\\p{N}&])${escaped(initials)}(?![\\p{L}\\p{N}&])`, 'gu') : null;
  const shortPattern = short ? namePattern(short, true) : null;
  // In brackets or after a dollar sign, as finance sites write it. One letter alone also needs the exchange: "(NYSE: V)".
  const code = ticker && escaped(ticker.toUpperCase());
  const symbol = code ? new RegExp(`\\((?:[A-Z]{2,}[A-Za-z]*:\\s?)${code.length > 1 ? '?' : ''}${code}\\)|\\$${code}(?![A-Za-z])`) : null;
  const texts = articles.map((a) => ({ title: plain(readable(a.title)), about: plain(a.description ?? '') }));
  // "target.com" and "@target" are the company, not the word.
  const asWord = (t: string) => [...t.matchAll(pattern)].some((m) => isLower(m[0]) && !/[@#/.]$/.test(t.slice(0, m.index)) && !/^\.\p{L}/u.test(t.slice(m.index + m[0].length)));
  const everyday = company && !/[\s,&-]/.test(core) && texts.some((t) => asWord(t.title) || asWord(t.about));
  const strict = everyday || (company && ORDINARY.test(core));

  const judge = ({ title, about }: { title: string; about: string }): Verdict => {
    // "Best Buy" is neither a list of the best nor advice to buy.
    const neutral = company ? title.replace(pattern, 'Acme') : title;
    if (ADVERT.test(neutral)) return NO;
    // A listed company has a longer name of its own: "Chipotle Mexican Grill, Inc."
    if (company && !ticker && isLongerName(title, about, pattern)) return NO;
    // The title says "Prudential", the summary says which.
    if (stranger && [...about.matchAll(pattern)].some((m) => stranger.test(about.slice(m.index + m[0].length)))) return NO;
    if (foreignForm && shortPattern && [...about.matchAll(shortPattern)].some((m) => foreignForm.test(about.slice(m.index + m[0].length)))) return NO;
    let mention: number | undefined;
    if (company) {
      if (SHOPPING.test(neutral)) return NO;
      // The summary under the headline often settles it: "Target Corp (NYSE: TGT) said...".
      const known = !!symbol?.test(about) || [...about.matchAll(pattern)].some((m) => !isLower(m[0]) && /^,?\s/.test(about.slice(m.index + m[0].length)) && COMPANY_CUE.test(about.slice(m.index + m[0].length)));
      // "Siemens Mobility wins": the summary speaks of Siemens itself as well.
      const next = [...title.matchAll(pattern)].map((m) => /^\s+(\p{Lu}[\p{L}-]+)/u.exec(title.slice(m.index + m[0].length))?.[1]).find(Boolean);
      const unit = !!next && [...about.matchAll(pattern)].some((m) => !isLower(m[0]) && !/^\s+\p{Lu}/u.test(about.slice(m.index + m[0].length)));
      mention = mentionScore(title, pattern, strict, known, stranger, ticker, unit);
      const named = [...about.matchAll(pattern)].length > 0;
      // "United" is also a football club.
      if (mention === undefined && shortPattern && (named || short !== 'United')) mention = mentionScore(title, shortPattern, true, named, foreignForm);
      if (mention === undefined && initialsPattern) mention = mentionScore(title, initialsPattern, true, known);
      if (mention === undefined && symbol?.test(title)) mention = 1;
    } else {
      // A theme inside a company's name is not the theme: "Alignment Healthcare, Inc."
      const also = ALSO[core.toLowerCase().replace(/s$/, '')];
      const hit = [...title.matchAll(pattern), ...(also ? title.matchAll(also) : [])].find((m) => !/^,?\s+(?:Inc|Corp|Ltd|LLC|PLC)\b/i.test(title.slice(m.index + m[0].length)));
      if (hit) mention = hit.index < title.length * 0.6 ? 1 : 0;
      // "Washington widens tech blockade": the summary names the theme, and the title is about business or the state.
      else if (about.search(pattern) >= 0 && EVENT.test(title) && POLICY.test(title)) mention = 0;
    }
    if (mention === undefined || (/^tariffs?$/i.test(core) && OTHER_TARIFF.test(title))) return NO;
    // The name itself says nothing about the event: "Tariffs", "Commercial real estate".
    const rest = title.replace(pattern, ' ');
    const event = EVENT.test(rest);
    // A column rather than a report: "Kroger: Early Signs Of A Turnaround".
    const column = company && title.replace(pattern, '#').startsWith('#:');
    const grave = GRAVE.test(title);
    // "Stop & Shop" is not an opinion.
    const weak = (company ? aside(title, pattern, grave) + (ANECDOTE.test(rest) && !grave ? 2 : 0) + (PRICE_MOVE.test(title) && !CAUSE.test(title) ? 2 : 0) : INCIDENTAL.test(rest) ? 3 : 0)
      + (NOT_NEWS.test(neutral) || (ROUTINE.test(neutral) && !grave) ? 3 : 0) + (TEASER.test(neutral) && !grave ? 2 : 0) + (CLICKBAIT.test(neutral) ? 2 : 0) + (column ? 2 : 0)
      // An opinion or an explainer, so a plain report of the same event wins.
      + (OPINION.test(neutral) ? 1 : 0) + (title.includes('?') ? 1 : 0);
    return { score: mention + (event ? 2 : 0) + (!company && POLICY.test(rest) ? 1 : 0) - weak, sound: event && weak === 0 };
  };

  const own = new Set(plain(core).toLowerCase().split(/[^\p{L}\p{N}]+/u));
  const kept = articles.flatMap((a, i) => {
    const url = safeUrl(a.url);
    const title = readable(a.title);
    const { score, sound } = judge(texts[i]);
    if (!url || !title || score < GOOD - 1 || NOT_PRESS.test(new URL(url).hostname)) return [];
    const at = parseGdeltDate(a.seendate ?? '');
    return [{ title, url, score, sound, at, told: telling(title, texts[i].about, own, at) }];
  }).sort((a, b) => b.score - a.score);
  // Each story keeps all its tellings, best first. A version that matches two of them shows that they are one.
  let stories: Array<typeof kept> = [];
  for (const k of kept) {
    const same = stories.filter((s) => s.some((x) => sameEvent(x.told, k.told, SAME_EVENT_MS, company)));
    if (same.length === 0) stories.push([k]);
    else {
      stories = stories.filter((s) => !same.slice(1).includes(s));
      same[0].push(...same.slice(1).flat(), k);
    }
  }
  const signed = (k: (typeof kept)[number]) => !pressFirst || isAnswerable(k.url, core);
  const told = stories.map((s) => s.find((k) => k.score >= GOOD && signed(k)) ?? s[0]);
  const press = told.filter((b) => b.score >= GOOD && signed(b));
  // Sites nobody signs for only make up the numbers.
  const unsigned = told.filter((b) => b.score >= GOOD && !signed(b)).slice(0, Math.max(0, FILL_TO - press.length));
  const best = [...press.slice(0, MAX_HEADLINES), ...unsigned, ...told.filter((b) => b.score < GOOD && signed(b))];
  const good = Math.min(press.length, MAX_HEADLINES);
  // A story that names the target late but reports an event may stand in when there is little else. A weak one never does.
  const spare = best.slice(good).filter((b) => b.sound || b.score >= GOOD).slice(0, Math.max(0, FILL_TO - good));
  return { good, everyday, headlines: [...best.slice(0, good), ...spare].map(({ title, url, at }) => ({ title, url, date: Number.isFinite(at) ? new Date(at).toISOString() : null })) };
}

export const pickHeadlines = (articles: Article[], name: string, company: boolean, options: { ticker?: string } = {}): Headline[] => rankHeadlines(articles, name, company, options).headlines;
