/** Names and headlines as text. No server code in here: the browser uses it too. */

/** Plain phrase safe to place between double quotes in a search query. */
export const phrase = (s: string) => s.normalize('NFKC').replace(/["“”„\\\p{C}]/gu, ' ').replace(/\s+/g, ' ').trim();
export const quoted = (s: string) => `"${phrase(s)}"`;

export const cleanTitle = (s: string) => {
  const t = s.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  return t.length > 180 ? `${t.slice(0, 177)}...` : t;
};
/** Links come from third parties; anything but http(s) must never reach an href. */
export function safeUrl(raw: string | null | undefined): string | null {
  try {
    const u = new URL(raw ?? '');
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch { return null; }
}

const SUFFIXES = new Set(['inc', 'incorporated', 'corp', 'corporation', 'co', 'company', 'companies', 'ltd', 'limited', 'plc', 'llc', 'llp', 'lp', 'sa', 'ag', 'nv', 'se', 'group', 'holdings', 'holding', 'com', 'the', 'de', 'new', 'adr']);
/** Comparable words of a company or page name, without legal suffixes. */
export function nameTokens(s: string): string[] {
  const words = s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/\/\s*[a-z]{2,3}\/?$/, '').replace(/\.com\b/g, ' com').replace(/['’.]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  while (words.length > 1 && SUFFIXES.has(words[words.length - 1])) words.pop();
  if (words.length > 1 && words[0] === 'the') words.shift();
  return words;
}
export const startsWithTokens = (full: string[], prefix: string[]) =>
  prefix.length > 0 && prefix.length <= full.length && prefix.every((t, i) => full[i] === t);

/** "The Boeing Company" -> "Boeing", "Nike, Inc." -> "Nike": the part of a company name that people actually write. */
export function coreName(name: string): string {
  const core = nameTokens(name).join(' ');
  const same = (w: string[]) => w.length > 0 && nameTokens(w.join(' ')).join(' ') === core;
  let words = phrase(name).replace(/[‘’]/g, "'").split(' ');
  while (same(words.slice(0, -1))) words = words.slice(0, -1);
  if (same(words.slice(1))) words = words.slice(1);
  return words.join(' ').replace(/[^\p{L}\p{N}]+$/u, '');
}

export const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Joining instructions, not news about the vendor: "held via Zoom", "using Microsoft Teams". */
const CONFERENCING = /\b(?:(?:Microsoft|MS)\s+Teams|Google\s+Meet|(?:via|by|on|through|using|over)\s+(?:the\s+)?(?:Zoom(?:Gov)?|(?:Cisco\s+)?Webex))\b/gi;
export const COMPANY_CUE = /^(?:['’]s\b|,?\s+(?:Inc|Incorporated|Corp|Corporation|Co|Company|LLC|Ltd|PLC|N\.A|U\.?S\.?A?|International|Holdings|Group)\b)/i;

/** Without accents, because papers write both "Nestlé" and "Nestle". Latin letters only: in Japanese the marks make a different letter. */
export const plain = (s: string) => s.normalize('NFD').replace(/(?<=\p{Script=Latin}\p{M}*)\p{M}/gu, '').normalize('NFC');

/** Finds a company name or a theme in plain() text. null when the name holds no letters or digits. */
export function namePattern(name: string, company: boolean): RegExp | null {
  const words = plain(company ? coreName(name) : phrase(name).replace(/[‘’]/g, "'")).split(/[\s,&-]+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')).filter((w, i) => w && !(company && i > 0 && /^and$/i.test(w)));
  if (words.length === 0) return null;
  const parts = words.map(escaped);
  // Themes may be typed in the singular or plural.
  if (!company) parts.push(parts.pop()!.replace(/(?:ies|y)$/i, '(?:y|ies)').replace(/([^s)])s$|(?<=[^)])$/i, '$1s?'));
  // "$3M" and "1.3M" are amounts, not 3M.
  const amount = /^\d/.test(words[0]) ? '(?<!\\p{Sc}\\s?|\\d[.,])' : '';
  return new RegExp(`(?<![\\p{L}\\p{N}])${amount}${parts.join('[\\s,.&-]+(?:and\\s+)?')}(?![\\p{L}\\p{N}])`, 'giu');
}
export const isLower = (s: string) => s === s.toLowerCase() && /\p{L}/u.test(s);

/**
 * Picks the texts that name the target, as opposed to mentioning it in passing somewhere in a long document.
 * Looks at all texts together: if a company's name also turns up in lowercase ("visa", "target"), it is an ordinary
 * word, and then only "Visa Inc." and the like count, not "Visa Waiver Program".
 */
export function aboutTarget(name: string, company: boolean, texts: string[]): boolean[] {
  const pattern = namePattern(name, company);
  if (!pattern) return texts.map(() => false);
  const isTool = phrase(name).replace(CONFERENCING, '').trim() === '';
  const hits = texts.map((t) => {
    const text = plain(isTool ? t : t.replace(CONFERENCING, ' '));
    return [...text.matchAll(pattern)].map((m) => ({ lower: isLower(m[0]), cue: COMPANY_CUE.test(text.slice(m.index + m[0].length)) }));
  });
  if (!company) return hits.map((h) => h.length > 0);
  const ordinary = !/[\s,&-]/.test(coreName(name)) && hits.some((h) => h.some((x) => x.lower));
  return hits.map((h) => h.some((x) => !x.lower && (!ordinary || x.cue)));
}

/** "If Mr. Roe resigns", "upon a termination": what would happen, not what did. */
const CONDITION = new RegExp([String.raw`\b(?:if|unless|in the event|in case of|other than for|for any reason|regardless of)\b`, String.raw`\bupon (?:an?|any|such) (?:\w+ ){0,3}(?:termination|retirement|resignation|departure|separation|death|change)\b`,
  String.raw`^(?:\w+, )?upon (?:the |his |her |their )?(?:termination|retirement|resignation|departure|separation|death)\b`].join('|'), 'i');
/** What a pay plan says about people who leave. */
const PLAN_TERMS = /\b(?:(?:qualifying|covered|involuntary|constructive) termination|vest(?:s|ed|ing)?|unvested|awards?|(?:stock|share|performance) options?|options|[PR]SUs?|forfeit\w*|clawback|tranche|participants?|good reason|(?:severance|retirement|termination) (?:benefits|provisions)|payments and benefits|terms (?:and conditions )?of)\b/i;
export const isConditional = (sentence: string) => CONDITION.test(sentence);
/** "Following the appointment of Jane Roe as Chief Executive Officer, the Committee approved an award": the way into a sentence about pay is a fact. */
const AFTER_MOVE = /^Following the (?:appointment|election|promotion) of \p{Lu}/u;
/** Nobody comes or goes in such a sentence, whatever its verbs. */
export const isHypothetical = (sentence: string) => isConditional(sentence) || !AFTER_MOVE.test(sentence) && PLAN_TERMS.test(sentence.replace(/^subject to the terms (?:and conditions )?of [^,;]{1,80}, /i, ''));
