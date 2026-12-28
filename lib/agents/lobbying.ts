import { z } from 'zod';
import { isCompany } from '@/lib/catalog/sources';
import type { ResolvedEntity } from '@/lib/types/contracts';
import { recordName } from './entity';
import { htmlToText } from './filing-text';
import { fetchJson, type HttpOptions } from './http';
import { type Agent, type AgentContext, AgentIssue, coreName, DAY, evidence, isoDate, nameTokens, output, phrase, safeUrl, startsWithTokens } from './shared';

// ---------- Whose record is it? ----------
const words = (s: string) => nameTokens(s).filter((t) => t !== 'and');
/** "Visa U.S.A. Inc.", "Kia America, Inc.", "BMW of North America, LLC": the national arm of the same firm. */
const NATIONAL = new Set(['usa', 'us', 'america', 'americas', 'north', 'of']);
const withoutCountry = (tokens: string[]) => {
  const t = [...tokens];
  while (t.length > 1 && NATIONAL.has(t.at(-1)!)) t.pop();
  return t;
};
const GROUP = /\bgroup\b/i;
const LEGAL_OPENING = /^(?:The )?(.{2,80}?),? (?:Inc|Incorporated|LLC|L\.L\.C|Ltd|Limited|Corp|Corporation|Company|plc|GmbH|S\.A)\b/;
/** The registered name. Private companies are not on the SEC's list, but their page mostly opens with it: "Publix Super Markets, Inc., doing business as...". */
export function legalNameOf(e: ResolvedEntity): string | null {
  if (e.legal_name) return e.legal_name;
  const found = LEGAL_OPENING.exec(e.description ?? '')?.[1];
  return found && startsWithTokens(words(found), words(e.name)) ? found : null;
}
/**
 * Whether a name in a public record is surely this organisation: the same name without its legal form, or one that starts with
 * the full registered name. One word is too little to start with ("Target Hospitality" is not Target), unless `arms` says that
 * the records are of one trade, where "Medtronic Vascular" can only be Medtronic.
 */
export function isOwnName(e: ResolvedEntity, filed: string, arms = false): boolean {
  const tokens = words(filed);
  const legal = legalNameOf(e);
  const own = legal ? words(legal) : [];
  // Two unrelated firms share this name, and the German one always writes its legal form.
  if (tokens.includes('kgaa') && !/\bkgaa\b/i.test(legal ?? '')) return false;
  const plain = withoutCountry(tokens).join(' ');
  if ([...(legal ? [legal] : []), e.name, recordName(e)].some((n) => words(n).join(' ') === plain || words(n).join(' ') === tokens.join(' '))) {
    return tokens.length > 1 || !GROUP.test(filed) || GROUP.test(legal ?? e.name);
  }
  return (own.length > 1 || (arms && own.length === 1)) && startsWithTokens(tokens, own);
}
/** Records under a name that several organisations or a person share cannot be told apart. */
export function requireOrganisation(ctx: AgentContext): void {
  if (!isCompany(ctx.mission.target_type) || ctx.entity.is_topic) throw new AgentIssue('not_applicable', 'kept for organisations only');
  if (ctx.entity.is_shared || ctx.entity.is_person) throw new AgentIssue('not_applicable', 'the name does not stand for one organisation');
}
/** What to search a register for. The filter comes afterwards, so this may be broad. */
export const searchName = (e: ResolvedEntity) => phrase(coreName(legalNameOf(e) ?? recordName(e)).replace(/[,.]/g, ' '));

// ---------- Reports ----------
const filingsSchema = z.object({
  count: z.number(), next: z.string().nullish(),
  results: z.array(z.object({
    filing_uuid: z.string(), filing_type: z.string(), filing_year: z.number(), filing_period: z.string().nullish(), filing_document_url: z.string().nullish(),
    income: z.string().nullish(), expenses: z.string().nullish(), dt_posted: z.string(),
    registrant: z.object({ id: z.number(), name: z.string() }), client: z.object({ name: z.string() }),
    lobbying_activities: z.array(z.object({ general_issue_code: z.string().nullish(), general_issue_code_display: z.string().nullish(), description: z.string().nullish() })).nullish(),
  })),
});
type Filing = z.infer<typeof filingsSchema>['results'][number];
/** A report for one quarter; quarters are numbered so that they can be counted. */
interface Report extends Filing { quarter: number }
export interface Issue { area: string; text: string; code?: string }

const PERIODS = ['first_quarter', 'second_quarter', 'third_quarter', 'fourth_quarter'];
const ORDINAL = ['first', 'second', 'third', 'fourth'];
const PAGE_SIZE = 25;
/** Reports are due 20 days after a quarter ends. */
const DUE_DAYS = 21;
const endOf = (quarter: number) => Date.UTC(Math.floor(quarter / 4), (quarter % 4) * 3 + 3, 1);
const startOf = (quarter: number) => Date.UTC(Math.floor(quarter / 4), (quarter % 4) * 3, 1);
const quarterName = (quarter: number) => `the ${ORDINAL[quarter % 4]} quarter of ${Math.floor(quarter / 4)}`;

/** One report per firm, client and quarter. An amendment replaces what it corrects; registrations are not reports. Newest first. */
export function latestReports(filings: Filing[]): Report[] {
  const kept = new Map<string, Report>();
  for (const f of [...filings].sort((a, b) => Date.parse(b.dt_posted) - Date.parse(a.dt_posted))) {
    const part = PERIODS.indexOf(f.filing_period ?? '');
    if (part < 0 || !/^[1-4Q]/.test(f.filing_type)) continue;
    const quarter = f.filing_year * 4 + part;
    const key = `${f.registrant.id} ${words(f.client.name).join(' ')} ${quarter}`;
    if (!kept.has(key)) kept.set(key, { ...f, quarter });
  }
  return [...kept.values()].sort((a, b) => b.quarter - a.quarter);
}

/** Four quarters up to `last`, added up exactly, or null when a report is missing or gives no amount. */
export function inHouseTotal(reports: Report[], last: number): number | null {
  let sum = 0;
  for (let q = last; q > last - 4; q--) {
    const r = reports.find((x) => x.quarter === q);
    // Below $5,000 the form asks for no amount. Without any activity there is none.
    if (!r || (!r.expenses && !r.filing_type.endsWith('Y'))) return null;
    sum += Number(r.expenses ?? 0);
  }
  return Number.isFinite(sum) ? sum : null;
}
/** What outside firms were paid. Newest reports come first, so a quarter is complete once older ones have been reached. */
export function outsideTotal(reports: Report[], last: number, readBackTo: number): number | null {
  if (readBackTo > endOf(last - 3)) return null;
  const sum = reports.filter((r) => r.quarter <= last && r.quarter > last - 4).reduce((n, r) => n + Number(r.income ?? 0), 0);
  return sum > 0 ? sum : null;
}

// ---------- What it asks for ----------
const BILL = String.raw`(?:(?:H\.?\s?R|S|P\.?\s?L|Pub(?:lic)?\.?\s?L(?:aw)?|H\.?\s?J\.?\s?Res|S\.?\s?J\.?\s?Res)\.?\s?(?:No\.?\s?)?\d[\d-]*)`;
const BILLS = String.raw`${BILL}(?:\s*(?:[/&,;]|and)\s*${BILL})*`;
const LEAD_IN = /^(?:general )?(?:(?:issues?|matters?|discussions?|policy proposals|policies|provisions|legislation|proposals|monitoring issues) (?:(?:broadly |generally )?(?:related|relating|pertaining) to|regarding|concerning|in support of|surrounding)|regarding|discussed(?: proposals related to)?)\s+(?:the (?=[A-Z]))?/i;
const BOILERPLATE = /\bno (?:specific )?(?:bills?|legislation)\b|^(?:general|various|other|all) (?:issues|matters)|^(?:n\/a|none)$|^(?:general )?[\p{L}/]+ issues?$|^policy issues/iu;
/** Trims what says nothing to a reader: bill numbers in front or behind, "Issues related to". What is left stands in the report word for word. */
export function tidyIssue(raw: string): string | null {
  let s = raw.trim();
  for (let i = 0; i < 3; i++) {
    s = s.replace(/^[\s•·*\-–—,;:.&]+/, '').replace(LEAD_IN, '').replace(/^[A-Z]{2,5}-\d{4}-[A-Z]-\d+\b/, '').replace(new RegExp(String.raw`^${BILLS}\s*[-–—,:;.]*\s*(?:the (?=[A-Z]))?`), '')
      .replace(new RegExp(String.raw`(?:\s*\((?:see )?${BILLS}\)|[\s,;:-]+${BILLS})$`), '').replace(/[\s.,;:\-–—]+$/, '');
  }
  if (s.length < 5 || s.length > 160 || !/\p{L}{3}/u.test(s) || BOILERPLATE.test(s)) return null;
  // A bill number left in the middle mostly means that several entries ran together.
  if (new RegExp(String.raw`\b${BILL}`).test(s)) return null;
  // Cut out of a longer sentence, or half of a bracket.
  if ((s.match(/\(/g)?.length ?? 0) !== (s.match(/\)/g)?.length ?? 0) || /\b(?:and|or|of|the|to|for|including|with)$/i.test(s) || /^(?:and|or|of|for|with)\b/i.test(s)) return null;
  return s;
}
/** Issue texts are lists: one entry a line, or parted by semicolons or full stops. */
export const splitIssue = (text: string): string[] => text.split(/\n|;(?![^()]*\))|\s•\s|\s(?=Issues? (?:related|relating|pertaining) to\b|Discussed\s)/).flatMap((line) => line.split(/(?<=[a-z)\d][a-z)\d%’”"]\.)\s+(?=[A-Z])/))
  .flatMap((part) => { const s = tidyIssue(part); return s ? [s] : []; });

/** The search service runs the lines of a list together. The report itself keeps them apart. */
export function issuesInReport(html: string): Issue[] {
  return [...html.matchAll(/15\. General issue area code\s*(.*?)16\. Specific lobbying issues\s*<\/p>\s*<p[^>]*>(.*?)<\/p>/gs)].map((m) => ({ area: htmlToText(m[1]), text: htmlToText(m[2]) }));
}

const plainWords = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[’']s\b/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const SMALL = new Set(['and', 'the', 'for', 'with', 'act', 'issues', 'related', 'relating', 'policy', 'policies', 'legislation', 'including', 'general', 'federal', 'implementation', 'reform', 'programs', 'program']);
/** New in the text, not a new year of an old subject: the words do not stand in any earlier report, and most of those that matter never occurred there at all. */
export function isNewIssue(issue: string, earlier: string): boolean {
  const before = plainWords(earlier);
  const own = plainWords(issue);
  if (` ${before.join(' ')} `.includes(` ${own.join(' ')} `)) return false;
  const known = new Set(before.map((w) => w.replace(/s$/, '')));
  const telling = own.filter((w) => w.length > 1 && !SMALL.has(w) && !/^(?:fy|cy)?\d+$/.test(w));
  return telling.length > 1 && telling.filter((w) => !known.has(w.replace(/s$/, ''))).length * 2 >= telling.length;
}

/** Subjects a company adds to its list that seldom say much about its business: civil rights, veterans, sports, government, religion, the constitution. */
const ASIDE = new Set(['CIV', 'VET', 'SPO', 'GOV', 'REL', 'CON']);
/** Up to three phrases, one from each issue area first, plain subjects before the names of bills. */
export function pickIssues(issues: Issue[], earlier: string | null): { words: string[]; areas: string[]; isNew: boolean } {
  const areas = issues.map((i) => ({ area: i.area, aside: ASIDE.has(i.code ?? ''), list: splitIssue(i.text) }))
    .sort((a, b) => Number(a.aside) - Number(b.aside) || b.list.length - a.list.length);
  const choose = (keep: (s: string) => boolean, short: boolean) => {
    // Subjects before bills, otherwise in the order of the report. What is new should also fit a headline; what is not must
    // not become one just by being short.
    const rank = (s: string) => (short && s.length > 120 ? 2 : 0) + (/\bAct\b/i.test(s) ? 1 : 0);
    const lists = areas.map((a) => a.list.filter(keep).sort((x, y) => rank(x) - rank(y)));
    const out: string[] = [];
    for (let i = 0; out.length < 3 && i < 3; i++) {
      for (const list of lists) if (list[i] && out.length < 3 && !out.some((o) => o.toLowerCase() === list[i].toLowerCase())) out.push(list[i]);
    }
    return out.sort((x, y) => rank(x) - rank(y));
  };
  const fresh = earlier === null ? [] : choose((s) => isNewIssue(s, earlier), true);
  return { words: fresh.length ? fresh : choose(() => true, false), areas: [...new Set(areas.map((a) => a.area).filter(Boolean))], isNew: fresh.length > 0 };
}

const API = 'https://lda.gov/api/v1/filings/';
/** With fewer earlier quarters than this, "new" would only mean that little was read. */
const MIN_EARLIER = 3;
const allText = (reports: Report[]) => reports.flatMap((r) => r.lobbying_activities ?? []).map((a) => a.description ?? '').join('\n');
const hasIssues = (r: Report) => (r.lobbying_activities ?? []).some((a) => a.description?.trim());

export const lobbying: Agent = async (ctx) => {
  requireOrganisation(ctx);
  const { entity } = ctx;
  const name = searchName(entity);
  if (name.replace(/\W/g, '').length < 2) throw new AgentIssue('too_short', 'search phrase too short');
  const key = process.env.LDA_API_KEY?.trim();
  const opts: HttpOptions = {
    source: 'LOBBYING', ttlSeconds: 86_400, limit: { max: 14, windowSeconds: 60 }, signal: ctx.signal, timeoutMs: 6_000, retries: 1,
    ...(key && { headers: { Authorization: `Token ${key}` } }),
  };
  const errors: string[] = [];
  let examined = 0;
  /** Newest first, across years, which takes fewer requests than asking year by year. */
  const read = async (filter: Record<string, string>, pages: number, enough: (found: Filing[]) => boolean) => {
    const found: Filing[] = [];
    let complete = false;
    for (let page = 1; page <= pages && !complete && !enough(found); page++) {
      try {
        const reply = await fetchJson(ctx.http, `${API}?${new URLSearchParams({ client_name: name, ...filter, ordering: '-dt_posted', page_size: String(PAGE_SIZE), page: String(page) })}`, filingsSchema, opts);
        found.push(...reply.results);
        complete = !reply.next;
      } catch (e) {
        if (page === 1) throw e;
        errors.push('incomplete: not all reports could be read');
        break;
      }
    }
    examined += found.length;
    return { found, back: complete ? 0 : Math.min(...found.map((f) => Date.parse(f.dt_posted))) };
  };
  // The last quarter whose reports are due by now. The one before it is still recent enough to talk about.
  const due = (() => { let q = Math.floor(ctx.now.getUTCFullYear() * 4 + ctx.now.getUTCMonth() / 3); while (endOf(q) + DUE_DAYS * DAY > Number(ctx.now)) q--; return q; })();
  const isRecent = (r: Report) => r.quarter >= due - 1;

  // In-house reports already include what outside firms were paid, so the two are never added up.
  const ownReports = (found: Filing[]) => {
    const own = latestReports(found.filter((f) => isOwnName(entity, f.registrant.name) && isOwnName(entity, f.client.name)));
    return own.filter((r) => r.registrant.id === own[0]?.registrant.id);
  };
  const inHouse = ownReports((await read({ registrant_name: name }, 2, (f) => new Set(ownReports(f).map((r) => r.quarter)).size >= 8)).found);
  const own = inHouse.length > 0 && isRecent(inHouse[0]) ? inHouse : [];

  let value: number | null = null;
  let prior: number | null = null;
  let source = own;
  if (own.length > 0) [value, prior] = [inHouseTotal(own, own[0].quarter), inHouseTotal(own, own[0].quarter - 4)];
  if (own.length === 0 || !hasIssues(own[0])) {
    const wanted = Date.parse(isoDate(endOf(due - 7)));
    // "JGB & Associates for Cornerstone on behalf of Stripe" is paid out of Cornerstone's fee, so such reports are left out.
    const { found, back } = await read({}, 3, (f) => f.length > 0 && Date.parse(f.at(-1)!.dt_posted) < wanted);
    const outside = latestReports(found.filter((f) => isOwnName(entity, f.client.name) && !isOwnName(entity, f.registrant.name))).filter((r) => r.quarter <= due);
    if (own.length === 0) {
      if (!outside[0] || !isRecent(outside[0])) throw new AgentIssue('no_results', 'no recent lobbying reports under this name');
      [value, prior] = [outsideTotal(outside, outside[0].quarter, back), outsideTotal(outside, outside[0].quarter - 4, back)];
    }
    const active = outside.filter(hasIssues);
    // The company's own report says it has no lobbyists on staff. What it asks for stands in the reports of the firms it hired.
    if (own.length === 0 || active[0]?.quarter === own[0].quarter) source = active.length ? active : outside;
  }
  const byFirm = source !== own;
  const quarter = source[0].quarter;
  const newest = source.filter((r) => r.quarter === quarter).sort((a, b) => Number(b.income ?? 0) - Number(a.income ?? 0));

  const issues: Issue[] = (await Promise.all(newest.slice(0, 3).map(async (r) => {
    const activities = r.lobbying_activities ?? [];
    const asSent = activities.map((a) => ({ area: a.general_issue_code_display ?? '', text: a.description ?? '', code: a.general_issue_code ?? undefined }));
    const url = safeUrl(r.filing_document_url);
    if (!url || !hasIssues(r)) return asSent;
    // Without its lines the text is harder to take apart, but still the report's own.
    const found = await ctx.http.text(url, opts).then(issuesInReport, () => []);
    const areaOf = (code: string) => activities.find((a) => a.general_issue_code && code.startsWith(a.general_issue_code))?.general_issue_code_display;
    return found.length ? found.map((i) => ({ area: areaOf(i.area) ?? i.area, text: i.text, code: i.area.slice(0, 3) })) : asSent;
  }))).flat();
  const before = source.filter((r) => r.quarter < quarter);
  const enough = new Set(before.filter(hasIssues).map((r) => r.quarter)).size >= MIN_EARLIER;
  const picked = pickIssues(issues, enough ? allText(before) : null);

  const said = picked.words[0];
  const who = byFirm ? `Lobbyists for ${entity.name}` : entity.name;
  const headline = (topic: string) => `${who} reported lobbying${topic} in ${quarterName(quarter)}`;
  // Too long for a headline: the words are still on the record.
  const quoted = said && !/[“”"]/.test(said) ? ` on “${said}”` : '';
  const topic = headline(quoted).length <= 180 ? quoted : '';
  const covers = value === null ? quarter : own.length ? own[0].quarter : quarter;
  const item = evidence('LOBBYING', newest[0].filing_uuid, headline(topic),
    safeUrl(newest[0].filing_document_url) ?? 'https://lda.gov/filings/public/filing/search/', newest[0].dt_posted.slice(0, 10), undefined, picked.isNew && topic ? 'new' : undefined);
  item.record = {
    kind: 'lobbying', value, prior: value === null ? null : prior, unit: 'usd',
    since: isoDate(startOf(value === null ? covers : covers - 3)), until: isoDate(endOf(covers) - DAY),
    ...(picked.areas.length && { names: picked.areas.slice(0, 5).map((area) => ({ name: area })) }), ...(picked.words.length && { words: picked.words }),
  };
  return output(ctx, [], [item], errors, examined);
};
