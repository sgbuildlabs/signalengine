/** Two-digit industry sectors as the Census Bureau's business survey uses them, with a plain name. */
export const INDUSTRIES = {
  11: 'agriculture', 21: 'mining, oil and gas', 22: 'utilities', 23: 'construction', 31: 'manufacturing', 42: 'wholesale', 44: 'retail',
  48: 'transport and warehousing', 51: 'software, media and telecoms', 52: 'finance and insurance', 53: 'real estate', 54: 'professional and technical services',
  56: 'business support services', 61: 'education', 62: 'health care', 71: 'arts and leisure', 72: 'hotels and restaurants', 81: 'other services',
} as const;
export type Industry = keyof typeof INDUSTRIES;

/** Upper bound of each run of SEC industry codes (SIC), in order. null: the code says too little about the business. */
const BY_SIC: Array<[number, Industry | null]> = [
  [99, null], [999, 11], [1499, 21], [1999, 23], [2710, 31], [2741, 51], [3999, 31], [4799, 48], [4899, 51], [4949, 22], [4959, 56], [4999, 22], [5199, 42], [5799, 44], [5899, 72], [5999, 44],
  [6499, 52], [6599, 53], [6797, 52], [6798, 53], [6799, 52], [7099, 72], [7299, 81], [7319, 54], [7369, 56], [7370, 51], [7371, 54], [7372, 51], [7373, 54], [7374, 51],
  [7379, 54], [7389, null], [7499, null], [7799, 81], [7841, 51], [7999, 71], [8099, 62], [8199, 54], [8299, 61], [8399, 62], [8699, null], [8799, 54],
];
export function industryOfSic(sic: string | null | undefined): Industry | null {
  const code = /^\d{3,4}$/.test(sic ?? '') ? Number(sic) : NaN;
  return BY_SIC.find(([upTo]) => code <= upTo)?.[1] ?? null;
}

/** Order matters: "gas utilities" are utilities, "property insurance" is insurance, "water transport" is transport. */
const BY_NAME: Array<[RegExp, Industry]> = [
  [/\b(bank(ing|s)?|financ\w*|insur\w*|casualty|payments?|fintech|wealth|asset management|capital markets)\b/i, 52],
  [/\b(retail\w*|e-?commerce|grocer\w*|pharmac(?:y|ies)|consumer goods stores)\b/i, 44], [/\b(wholesal\w*|distribution)\b/i, 42],
  [/\b(health clubs?|fitness (?:clubs?|cent(?:er|re)s?|company|chain)|gyms|casinos?)\b/i, 71], [/\b(waste (?:disposal|management|collection)|recycling company)\b/i, 56],
  [/\b(health\w*|hospitals?|medical|life sciences providers?|care providers?)\b/i, 62],
  [/\b(manufactur\w*|automotive|aerospace|pharma\w*|chemicals?|semiconductors?|industrials?)\b/i, 31],
  [/\b(telecom\w*|media|software|publishing|technology sector|high.?tech)\b/i, 51],
  [/\b(construct\w*|homebuild\w*)\b/i, 23],
  [/\b(transport\w*|logistics|airlines?|shipping|freight|rail\w*|warehous\w*)\b/i, 48],
  [/\butilit\w*\b/i, 22], [/\b(oil|gas|mining|petroleum)\b/i, 21], [/\b(electric\w*|power|water|energy)\b/i, 22], [/\b(hotels?|hospitality|restaurants?|travel)\b/i, 72],
  [/\b(real estate|property)\b/i, 53], [/\b(education|universit\w*|schools?)\b/i, 61], [/\b(professional services|consult\w*|legal|IT services)\b/i, 54],
  [/\b(agricultur\w*|farming)\b/i, 11], [/\b(entertainment|sports?|leisure|arts)\b/i, 71],
  // Last, because these words also turn up in descriptions of restaurants, shops and banks.
  [/\bfurniture\b/i, 44], [/\b(?:(?:foods?|drinks?|beverages?)(?! (?:delivery|services?|banks?|safety))|(?:consumer|household) goods)\b/i, 31], [/\b(artificial intelligence|AI models?)\b/i, 51],
];
/** A description that names three or more trades is of a group with no single one: Siemens is not a hospital. */
export function industryOfDescription(text: string): Industry | null {
  const named = new Set(BY_NAME.filter(([re]) => re.test(text)).map(([, industry]) => industry));
  return named.size > 2 ? null : industryOfName(text);
}
export const industryOfName = (name: string): Industry | null => BY_NAME.find(([re]) => re.test(name))?.[1] ?? null;
