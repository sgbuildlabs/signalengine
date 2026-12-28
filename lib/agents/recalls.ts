import { z } from 'zod';
import { submissionsSchema } from './edgar';
import { SEC_LIMIT, secHeaders } from './entity';
import { sentences, shorten } from './filing-text';
import { fetchJson, HttpError, type HttpOptions } from './http';
import { isOwnName, legalNameOf, requireOrganisation, searchName } from './lobbying';
import { type Agent, type AgentContext, AgentIssue, coreName, DAY, describeError, evidence, isoDate, nameTokens, output, safeUrl } from './shared';
import { isLower, namePattern, plain } from './text';

// ---------- What it does for a living ----------
/** The industry code on file with the SEC, or for everybody else what their page says they are. */
export interface Trade { sic: number | null; description: string }
export async function tradeOf(ctx: AgentContext): Promise<Trade> {
  const description = ctx.entity.description ?? '';
  const headers = secHeaders();
  if (!ctx.entity.cik || !headers) return { sic: null, description };
  const sic = await fetchJson(ctx.http, `https://data.sec.gov/submissions/CIK${ctx.entity.cik}.json`, submissionsSchema,
    { source: 'EDGAR', ttlSeconds: 6 * 3600, limit: SEC_LIMIT, headers, signal: ctx.signal }).then((s) => Number(s.sic) || null, () => null);
  return { sic, description };
}
type Range = [number, number];
/** A code settles it. The words of a page are only asked where there is none: Walmart's mentions health clinics. */
const trade = (ranges: Range[], says: RegExp, not?: RegExp) => ({ sic, description }: Trade): boolean =>
  (sic !== null ? ranges.some(([a, b]) => sic >= a && sic <= b) : says.test(description) && !not?.test(description));

const HOSPITAL = /\b(?:hospitals?|medical cent(?:er|re)|health(?:care)? system|clinic|universit(?:y|ies)|medical school|cancer cent(?:er|re))\b/i;
export const isHospitalOrUniversity = trade([[8060, 8069], [8220, 8221]], HOSPITAL);
export const makesDrugsOrDevices = trade([[2833, 2836], [3821, 3821], [3841, 3851], [8731, 8731]],
  /\b(?:pharmaceuticals?|biotech\w*|biopharma\w*|drugmaker|drug (?:company|maker|manufacturer)|medical (?:devices?|technology|equipment)|vaccines?|generic drugs)\b/i, HOSPITAL);
const FOOD = trade([[100, 999], [2000, 2099], [5140, 5149], [5311, 5311], [5331, 5331], [5399, 5499], [5912, 5912]],
  /\b(?:foods?|beverages?|grocer\w*|supermarkets?|confectioner\w*|dairy|meat|snacks?|brewer\w*|hypermarkets?|warehouse clubs?)\b/i);
const PHARMACIES = trade([[5122, 5122], [5912, 5912]], /\bpharmacy chain\b/i);
const CONSUMER_GOODS = trade([[2300, 2399], [2510, 2519], [2840, 2844], [3021, 3021], [3140, 3149], [3420, 3429], [3524, 3524], [3570, 3579], [3630, 3639], [3650, 3652], [3690, 3699], [3750, 3751], [3910, 3999],
  [5090, 5099], [5200, 5399], [5600, 5799], [5900, 5990]],
/\b(?:retail(?:er)?|supermarkets?|(?:department|discount|furniture|home improvement|toy|clothing|convenience) stores?|store chain|home goods|consumer (?:goods|products|electronics)|appliances?|toys?|furniture|footwear|apparel|clothing|sporting goods|bicycles?|e-?commerce)\b/i);
const RETAILERS = trade([[5200, 5399], [5600, 5799], [5900, 5990]], /\b(?:retail(?:er)?|supermarkets?|stores?|e-?commerce)\b/i);
const VEHICLES = trade([[3011, 3011], [3711, 3716], [3751, 3751], [3790, 3799]], /\b(?:automo(?:bile|tive)|automakers?|car(?:maker| manufacturer)|motorcycles?|trucks?|tires?|tyres?|electric vehicles?|recreational vehicles?|motorhomes?|school buses)\b/i);

// ---------- Two years, side by side ----------
const YEAR = 365;
interface Recall { id: string; date: string; name: string; url: string | null; reason: string | null; /** Higher is worse. */ rank: number; units: number | null }
/** Both periods are the same length and end where the data end, or a slow register would look like an improvement. */
export function twoYears<T extends { date: string }>(list: T[], until: string): { now: T[]; before: T[]; since: string } {
  const end = Date.parse(until);
  const [since, start] = [isoDate(end - (YEAR - 1) * DAY), isoDate(end - (2 * YEAR - 1) * DAY)];
  const sorted = [...list].sort((a, b) => b.date.localeCompare(a.date));
  return { now: sorted.filter((r) => r.date >= since && r.date <= until), before: sorted.filter((r) => r.date >= start && r.date < since), since };
}
const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const count = (n: number) => n.toLocaleString('en-US');
const recalls = (n: number, kind: string) => `${n === 0 ? 'no' : count(n)} ${kind} ${n === 1 ? 'recall' : 'recalls'}`;

function summary(source: 'FDA' | 'CPSC' | 'NHTSA', id: string, list: Recall[], until: string, page: string, title: (n: number) => string) {
  const { now, before, since } = twoYears(list, until);
  if (now.length === 0 && before.length === 0) return null;
  const worst = [...now].filter((r) => r.reason).sort((a, b) => b.rank - a.rank || (b.units ?? 0) - (a.units ?? 0) || b.date.localeCompare(a.date))[0];
  const item = evidence(source, id, `${title(now.length)} in the 12 months to ${day(until)}, against ${before.length === 0 ? 'none' : count(before.length)} the year before`, page, now[0]?.date ?? until);
  item.record = {
    kind: 'recalls', value: now.length, prior: before.length, unit: 'count', since, until,
    ...(now.length && { names: now.slice(0, 3).map((r) => ({ name: r.name, ...(r.units !== null && { value: r.units }), ...(r.url && { url: r.url }) })) }),
    ...(worst?.reason && { words: [worst.reason] }),
  };
  return item;
}
/** The first whole sentence, as it stands in the notice. */
const firstSentence = (s: string, skip = 0): string | null => {
  const found = sentences(s.replace(/\s+/g, ' ').trim())[skip];
  return found && found.length > 12 ? shorten(found, 240) : null;
};
const number = (s: string | null | undefined): number | null => {
  const [, digits, scale] = /(\d[\d,]*(?:\.\d+)?)(\s*million)?/i.exec(s ?? '') ?? [];
  return digits ? Math.round(Number(digits.replaceAll(',', '')) * (scale ? 1e6 : 1)) : null;
};
const nothing = (e: unknown): never[] => { if (e instanceof HttpError && e.status === 404) return []; throw e; };

// ---------- FDA: drugs, devices, food ----------
const enforcementSchema = z.object({
  meta: z.object({ last_updated: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), results: z.object({ total: z.number() }) }),
  results: z.array(z.object({
    event_id: z.string(), recalling_firm: z.string(), report_date: z.string().regex(/^\d{8}$/), classification: z.string().nullish(),
    product_description: z.string().nullish(), product_quantity: z.string().nullish(), reason_for_recall: z.string().nullish(),
  })),
});
type Enforcement = z.infer<typeof enforcementSchema>['results'][number];
const FDA_KIND = { drug: 'drug', device: 'medical device', food: 'food' } as const;
type Dataset = keyof typeof FDA_KIND;
const SEVERITY: Record<string, number> = { 'Class I': 3, 'Class II': 2, 'Class III': 1 };

/** Labels list sizes, packs and lot numbers after the name. */
const productName = (s: string) => shorten(/^(?:[^(,;.]|\([^)]*\)|[.,](?!\s))+/.exec(s)?.[0].trim() || s, 70);
/** One recall is filed as one row for each product, and all rows carry the same event number. */
export function byEvent(rows: Enforcement[]): Recall[] {
  const events = new Map<string, Enforcement[]>();
  for (const r of rows) events.set(r.event_id, [...(events.get(r.event_id) ?? []), r]);
  return [...events].map(([id, list]) => {
    const [first] = [...list].sort((a, b) => (SEVERITY[b.classification ?? ''] ?? 0) - (SEVERITY[a.classification ?? ''] ?? 0));
    const date = list.map((r) => r.report_date).sort()[0];
    const product = productName((first.product_description ?? 'Product').replace(/\s+/g, ' ').trim());
    const reason = first.reason_for_recall?.replace(/\s+/g, ' ').trim();
    const more = list.length > 1 ? ` and ${list.length - 1} more` : '';
    const quantity = list.length === 1 && /^[\d,]+ \w[\w ]{0,20}$/.test(first.product_quantity?.trim() ?? '') ? ` (${first.product_quantity!.trim()})` : '';
    return {
      id, date: `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}`, name: `${product}${more}${quantity}${reason ? `: ${shorten(firstSentence(reason) ?? reason, 110)}` : ''}`,
      url: /^\d+$/.test(id) ? `https://www.accessdata.fda.gov/scripts/ires/?Event=${id}` : null, reason: reason ? firstSentence(reason) : null,
      rank: SEVERITY[first.classification ?? ''] ?? 0, units: quantity ? number(quantity) : null,
    };
  });
}

export const fda: Agent = async (ctx) => {
  requireOrganisation(ctx);
  const what = await tradeOf(ctx);
  const medical = makesDrugsOrDevices(what);
  const datasets: Dataset[] = [...(medical || PHARMACIES(what) ? ['drug' as const] : []), ...(medical ? ['device' as const] : []), ...(FOOD(what) ? ['food' as const] : [])];
  if (datasets.length === 0) throw new AgentIssue('not_applicable', 'makes or sells no food, drugs or devices');
  const key = process.env.OPENFDA_API_KEY?.trim();
  const range = `[${isoDate(Number(ctx.now) - 800 * DAY)} TO ${isoDate(Number(ctx.now))}]`.replaceAll('-', '');
  let cut = false;
  const found = await Promise.all(datasets.map(async (dataset) => {
    const query = new URLSearchParams({ search: `recalling_firm:"${searchName(ctx.entity).replace(/[^\p{L}\p{N} -]/gu, ' ')}" AND report_date:${range}`, sort: 'report_date:desc', limit: '1000', ...(key && { api_key: key }) });
    const reply = await fetchJson(ctx.http, `https://api.fda.gov/${dataset}/enforcement.json?${query}`, enforcementSchema,
      { source: 'FDA', ttlSeconds: 86_400, missingTtlSeconds: 86_400, limit: { max: 60, windowSeconds: 60 }, signal: ctx.signal, timeoutMs: 7_000, retries: 1 }).catch(nothing);
    if (Array.isArray(reply)) return { dataset, rows: [], until: null };
    cut ||= reply.meta.results.total > reply.results.length;
    return { dataset, rows: reply.results.filter((r) => isOwnName(ctx.entity, r.recalling_firm, medical)), until: reply.meta.last_updated };
  }));
  const active = found.filter((f) => f.rows.length > 0);
  if (active.length === 0) throw new AgentIssue('no_results', 'no recalls under this name');
  if (cut) throw new AgentIssue('incomplete', 'more recalls than one reply holds');
  const until = active.map((f) => f.until!).sort()[0];
  const kind = active.map((f) => FDA_KIND[f.dataset]).join(' and ');
  const item = summary('FDA', 'recalls', active.flatMap((f) => byEvent(f.rows)), until, 'https://www.accessdata.fda.gov/scripts/ires/', (n) => `${ctx.entity.name} had ${recalls(n, kind)}`);
  return output(ctx, [], item ? [item] : [], [], found.reduce((n, f) => n + f.rows.length, 0));
};

// ---------- CPSC: consumer goods ----------
const named = z.array(z.object({ Name: z.string().nullish() })).nullish();
const cpscSchema = z.array(z.object({
  RecallID: z.number(), RecallDate: z.string().regex(/^\d{4}-\d{2}-\d{2}/), Title: z.string().nullish(), URL: z.string().nullish(),
  Products: z.array(z.object({ Name: z.string().nullish(), NumberOfUnits: z.string().nullish() })).nullish(),
  Manufacturers: named, Importers: named, Retailers: named, Hazards: named,
}));
type Notice = z.infer<typeof cpscSchema>[number];
/** "Walmart, Inc., of Bentonville, Arkansas" -> "Walmart, Inc." */
const firmOf = (s: string) => s.replace(/,?\s+(?:of|dba|d\/b\/a|doing business as|based in)\s.*$/is, '').trim();
const isFirm = (ctx: AgentContext, list: z.infer<typeof named>) => (list ?? []).some((m) => !!m.Name && isOwnName(ctx.entity, firmOf(m.Name)));

/** "Sold At: Lowe's, Target and other stores": a list of shops, so the name with a capital letter, or its web address, is the shop. */
export function isSoldAt(name: string, retailers: string[]): boolean {
  const pattern = namePattern(name, true);
  return !!pattern && retailers.some((r) => {
    const text = plain(r);
    return [...text.matchAll(pattern)].some((m) => {
      const [before, after] = [text.slice(0, m.index), text.slice(m.index + m[0].length)];
      // "Super Target Outdoors" and "Block Shop" are other shops: a capital word right before or after makes it a longer name.
      const joinedTo = /(\p{Lu}[\p{L}'’&]*)[^\S\n]+$/u.exec(before)?.[1];
      return (!isLower(m[0]) || /^\.com\b/i.test(after)) && (!joinedTo || /^(?:At|Online|The|And|Including|In|By|From|Through)$/i.test(joinedTo))
        && !/^[^\S\n]+(?!Stores?\b|Marketplace\b|Inc\b|Corp|Super\s?[Cc]enters?\b|And\b|Online\b|From\b)\p{Lu}/u.test(after);
    });
  });
}
function noticeToRecall(n: Notice): Recall {
  const products = (n.Products ?? []).flatMap((p) => p.Name?.trim() || []);
  const risk = /\bDue to\s+(.+)$/i.exec(n.Title ?? '')?.[1].split(/;/)[0].replace(/^(?:Risks? of|a )\s*/i, '').trim();
  const units = (n.Products ?? []).map((p) => number(p.NumberOfUnits));
  const total = units.length && units.every((u) => u !== null) ? units.reduce<number>((a, b) => a + b!, 0) : null;
  const text = `${n.Title ?? ''} ${n.Hazards?.[0]?.Name ?? ''}`;
  return {
    id: String(n.RecallID), date: n.RecallDate.slice(0, 10), url: safeUrl(n.URL),
    name: `${shorten(products[0] ?? n.Title ?? 'Product', 70)}${total ? ` (about ${count(total)} units)` : ''}${risk ? `: ${shorten(risk[0].toLowerCase() + risk.slice(1).toLowerCase(), 90)}` : ''}`,
    reason: n.Hazards?.[0]?.Name ? firstSentence(n.Hazards[0].Name) : null, rank: /\bdeaths?\b/i.test(text) ? 2 : /\bserious\b/i.test(text) ? 1 : 0, units: total,
  };
}

export const cpsc: Agent = async (ctx) => {
  requireOrganisation(ctx);
  const what = await tradeOf(ctx);
  if (!CONSUMER_GOODS(what)) throw new AgentIssue('not_applicable', 'makes or sells no consumer goods');
  const shop = RETAILERS(what);
  const until = isoDate(Number(ctx.now));
  // The service returns everything at once, so it must always be given a start.
  const start = isoDate(Date.parse(until) - 2 * YEAR * DAY);
  const name = coreName(ctx.entity.name);
  const ask = (field: 'Manufacturer' | 'Importer' | 'Retailer') =>
    fetchJson(ctx.http, `https://www.saferproducts.gov/RestWebServices/Recall?${new URLSearchParams({ format: 'json', [field]: name, RecallDateStart: start })}`, cpscSchema,
      { source: 'CPSC', ttlSeconds: 86_400, limit: { max: 30, windowSeconds: 60 }, signal: ctx.signal, timeoutMs: 7_000, retries: field === 'Retailer' ? 0 : 1 });
  const errors: string[] = [];
  const [made, imported, sold] = await Promise.all([ask('Manufacturer'), ask('Importer'),
    // The lists of shops are long texts and slow to search. The company's own recalls do not wait for them.
    shop ? ask('Retailer').catch((e: unknown) => { errors.push(describeError(e).text); return [] as Notice[]; }) : []]);
  const unique = (list: Notice[]) => [...new Map(list.map((n) => [n.RecallID, n])).values()];
  const own = unique([...made.filter((n) => isFirm(ctx, n.Manufacturers)), ...imported.filter((n) => isFirm(ctx, n.Importers))]);
  const ownIds = new Set(own.map((n) => n.RecallID));
  // What it brought in under its own name is its own doing. What it only sold is mostly somebody else's.
  const others = unique(sold.filter((n) => !ownIds.has(n.RecallID) && isSoldAt(name, (n.Retailers ?? []).flatMap((r) => r.Name ?? []))));
  const page = 'https://www.cpsc.gov/Recalls';
  const items = [
    summary('CPSC', 'made', own.map(noticeToRecall), until, page, (n) => `${ctx.entity.name} had ${recalls(n, 'consumer product')} of goods it made or imported`),
    summary('CPSC', 'sold', others.map(noticeToRecall), until, page, (n) => `${count(n)} ${n === 1 ? 'recall' : 'recalls'} covered other makers’ goods sold at ${ctx.entity.name}`),
  ].flatMap((i) => (i && (i.record!.value || i.external_id === 'made') ? i : []));
  return output(ctx, [], items, errors, made.length + imported.length + sold.length);
};

// ---------- NHTSA: vehicles, tires, parts ----------
const campaignsSchema = z.array(z.object({
  nhtsa_id: z.string(), report_received_date: z.string().regex(/^\d{4}-\d{2}-\d{2}/), manufacturer: z.string(), subject: z.string().nullish(), recall_type: z.string().nullish(),
  potentially_affected: z.string().nullish(), defect_summary: z.string().nullish(), do_not_drive: z.string().nullish(), fire_risk_when_parked: z.string().nullish(), recall_link: z.object({ url: z.string().nullish() }).nullish(),
}));
type Campaign = z.infer<typeof campaignsSchema>[number];
/** Makers that file under a name the rule cannot see through, by registered name. Checked by hand against the register. */
const FILES_AS: Record<string, string[]> = {
  'honda motor': ['Honda (American Honda Motor Co.)'], stellantis: ['Chrysler (FCA US, LLC)'], volkswagen: ['Volkswagen Group of America, Inc.'], 'nissan motor': ['Nissan North America, Inc.'],
  'mercedes benz': ['Mercedes-Benz USA, LLC'], bmw: ['BMW of North America, LLC'], 'bayerische motoren werke': ['BMW of North America, LLC'], 'lucid': ['Lucid USA, Inc.'], 'mazda motor': ['Mazda North American Operations'],
};
export function isMaker(ctx: Pick<AgentContext, 'entity'>, manufacturer: string): boolean {
  const legal = nameTokens(legalNameOf(ctx.entity) ?? ctx.entity.name).join(' ');
  return isOwnName(ctx.entity, manufacturer) || (FILES_AS[legal] ?? []).includes(manufacturer);
}
/** The first sentence of a notice only says which models. The next one says what is wrong with them. */
const defectOf = (c: Campaign) => { const second = firstSentence(c.defect_summary ?? '', 1); return second && !/^(?:As such|Owners|Dealers)\b/.test(second) ? second : null; };

/** Without the number of the rule it breaks, and without telling anybody what to do: "Do Not Ride: Wiring May Overheat/FMVSS 108". */
const subjectOf = (c: Campaign) => c.subject?.replace(/^Do Not (?:Ride|Drive)[^:]*:\s*/i, '').replace(/\/\s*FMVSS.*$/i, '').trim() || 'Recall';

export const nhtsa: Agent = async (ctx) => {
  requireOrganisation(ctx);
  if (!VEHICLES(await tradeOf(ctx))) throw new AgentIssue('not_applicable', 'makes no vehicles, tires or vehicle parts');
  const legal = nameTokens(legalNameOf(ctx.entity) ?? ctx.entity.name);
  const searched = [legal[0], ...(FILES_AS[legal.join(' ')] ?? []).map((n) => n.split(/[\s(]/)[0])].map((w) => w.toUpperCase().replace(/[^\p{L}\p{N}]/gu, ''));
  const table = 'https://data.transportation.gov/resource/6axg-epim.json';
  const opts: HttpOptions = { source: 'NHTSA', ttlSeconds: 86_400, limit: { max: 30, windowSeconds: 60 }, signal: ctx.signal, timeoutMs: 7_000, retries: 1 };
  const [rows, newest] = await Promise.all([
    fetchJson(ctx.http, `${table}?${new URLSearchParams({
      $select: 'nhtsa_id,report_received_date,manufacturer,subject,recall_type,potentially_affected,defect_summary,do_not_drive,fire_risk_when_parked,recall_link',
      $where: `(${[...new Set(searched)].map((w) => `upper(manufacturer) like '%${w}%'`).join(' OR ')}) AND report_received_date > '${isoDate(Number(ctx.now) - 800 * DAY)}'`,
      $order: 'report_received_date DESC', $limit: '1000',
    })}`, campaignsSchema, opts),
    // The table lags by some days. Without its newest day the comparison would favour the present.
    fetchJson(ctx.http, `${table}?${new URLSearchParams({ $select: 'max(report_received_date) as newest' })}`, z.array(z.object({ newest: z.string().regex(/^\d{4}-\d{2}-\d{2}/) })).min(1), opts),
  ]);
  const all = rows.filter((c) => isMaker(ctx, c.manufacturer));
  // A car maker's few recalls of spare parts are left out, so that the figure is of one thing.
  const type = ['Vehicle', 'Tire', 'Equipment', 'Child Seat'].map((t) => ({ t, n: all.filter((c) => c.recall_type === t).length })).sort((x, y) => y.n - x.n)[0].t;
  const kind = { Vehicle: 'vehicle', Tire: 'tire', Equipment: 'vehicle equipment', 'Child Seat': 'child seat' }[type]!;
  const own = all.filter((c) => c.recall_type === type);
  const list = own.map((c): Recall => {
    const units = number(c.potentially_affected);
    return {
      id: c.nhtsa_id, date: c.report_received_date.slice(0, 10), url: safeUrl(c.recall_link?.url), units, reason: defectOf(c),
      name: `${shorten(subjectOf(c), 110)}${units ? ` (up to ${count(units)} ${c.recall_type === 'Vehicle' ? 'vehicles' : 'units'})` : ''}`,
      rank: c.do_not_drive === 'Yes' ? 2 : c.fire_risk_when_parked === 'Yes' ? 1 : 0,
    };
  });
  const item = summary('NHTSA', 'recalls', list, newest[0].newest.slice(0, 10), 'https://www.nhtsa.gov/recalls', (n) => `${ctx.entity.name} had ${recalls(n, kind)}`);
  return output(ctx, [], item ? [item] : [], rows.length === 1000 ? ['incomplete: more recalls than one reply holds'] : [], rows.length);
};
