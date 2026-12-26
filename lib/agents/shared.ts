import { SIGNALS } from '@/lib/catalog/signals';
import { SOURCES } from '@/lib/catalog/sources';
import type {
  AgentStatus, EvidenceItem, HistoryPoint, HorizonDays, Mission, ResolvedEntity, Signal, SignalSeries, SourceId,
} from '@/lib/types/contracts';
import { HttpError, type HttpClient } from './http';

export interface AgentContext {
  entity: ResolvedEntity;
  mission: Mission;
  now: Date;
  http: HttpClient;
  signal?: AbortSignal;
}
export interface AgentOutput {
  status: AgentStatus;
  signals: Signal[];
  series: SignalSeries[];
  evidence: EvidenceItem[];
  errors: string[];
  records_examined: number;
}
export type Agent = (ctx: AgentContext) => Promise<AgentOutput>;

/** Reasons a source has nothing to offer. The code is stored first in `errors` and drives the plain-language message. */
export type IssueCode =
  | 'not_connected' | 'not_applicable' | 'not_listed' | 'no_page' | 'no_account' | 'no_sector' | 'no_results' | 'too_short'
  | 'key_refused' | 'rate_limited' | 'timeout' | 'unavailable' | 'unexpected' | 'incomplete';

export class AgentIssue extends Error {
  constructor(readonly code: IssueCode, message: string) { super(message); }
}

export function describeError(e: unknown): { code: IssueCode; text: string } {
  if (e instanceof AgentIssue) return { code: e.code, text: `${e.code}: ${e.message}` };
  if (e instanceof HttpError) {
    const code: IssueCode = e.kind === 'rate_limited' || e.kind === 'timeout' || e.kind === 'key_refused' ? e.kind
      : e.kind === 'network' || e.kind === 'http' ? 'unavailable' : 'unexpected';
    return { code, text: `${code}: ${e.message}` };
  }
  return { code: 'unexpected', text: `unexpected: ${e instanceof Error ? e.name : 'unknown error'}` };
}
export function statusFor(code: IssueCode): AgentStatus {
  if (code === 'rate_limited') return 'rate_limited';
  if (code === 'not_applicable') return 'skipped';
  if (code === 'not_listed' || code === 'no_page' || code === 'no_account' || code === 'no_sector' || code === 'no_results' || code === 'too_short') return 'no_data';
  return 'failed';
}

// ---------- Time ----------
export const DAY = 86_400_000;
export const startOfDay = (d: Date | number) => Math.floor(Number(d) / DAY) * DAY;
export const isoDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const windowDays = (h: HorizonDays) => (h === 30 ? 7 : h === 90 ? 14 : 30);

/** Half-open [start, end), epoch ms. */
export interface Window { start: number; end: number }
/** Current window first, then trailing ones; consecutive and equal length. `end` is exclusive. */
export function trailingWindows(end: number, days: number, history: number): Window[] {
  return Array.from({ length: history + 1 }, (_, i) => ({ start: end - (i + 1) * days * DAY, end: end - i * days * DAY }));
}
/** The last full day inside a window: what a windowed count is "as of". */
export const lastDay = (w: Window) => new Date(w.end - DAY).toISOString();

// ---------- Building results ----------
export interface Measurement {
  type: string;
  value: number;
  timestamp: string;
  windowDays: number;
  /** Oldest first, excluding the current value. */
  history: HistoryPoint[];
  url?: string | null;
  ref?: string | null;
}
export function toSignal(entityKey: string, m: Measurement): { signal: Signal; series: SignalSeries } {
  const def = SIGNALS[m.type];
  return {
    signal: {
      source: def.source, entity: entityKey, signal_type: m.type, raw_value: m.value, unit: def.unit, timestamp: m.timestamp,
      window_days: m.windowDays, source_url: m.url ?? null, raw_ref: m.ref ?? null,
      trace: [`Collected: ${SOURCES[def.source].provider}; raw=${m.value}; as_of=${m.timestamp.slice(0, 10)}; window_days=${m.windowDays}; history_points=${m.history.length}.`],
    },
    series: { source: def.source, signal_type: m.type, points: m.history },
  };
}

/** Builds the output; any note about missing pieces downgrades it to partial. Unusable numbers are dropped, not passed on. */
export function output(ctx: Pick<AgentContext, 'entity'>, measurements: Measurement[], evidence: EvidenceItem[], errors: string[], examined: number): AgentOutput {
  const usable = measurements.filter((m) => Number.isFinite(m.value));
  const built = usable.map((m) => toSignal(ctx.entity.key, m));
  return {
    status: usable.length === 0 ? 'no_data' : errors.length ? 'partial' : 'success',
    signals: built.map((b) => b.signal), series: built.map((b) => b.series),
    evidence, errors: usable.length === 0 && errors.length === 0 ? ['no_results: nothing found'] : errors, records_examined: examined,
  };
}

/** Fewer trailing windows than this says too little about what is usual. */
export const MIN_HISTORY = 4;

/**
 * Counts one thing per window for APIs that need a request each. Newest first, so when a limit cuts the
 * run short the remaining history is still consecutive.
 */
export async function countWindows(
  windows: Window[], count: (w: Window, index: number) => Promise<number>, concurrency = 3,
): Promise<{ counts: number[]; issue: string | null }> {
  const counts: Array<number | undefined> = [];
  let failure: unknown = null;
  counts[0] = await count(windows[0], 0);
  let next = 1;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (failure === null && next < windows.length) {
      const i = next++;
      try { counts[i] = await count(windows[i], i); } catch (e) { failure ??= e; }
    }
  }));
  if (failure === null) return { counts: counts as number[], issue: null };
  let kept = 0;
  while (counts[kept] !== undefined) kept++;
  if (kept - 1 < MIN_HISTORY) throw failure;
  return { counts: counts.slice(0, kept) as number[], issue: describeError(failure).text };
}

/** null when the thing never occurred in any window: silence throughout is absence of evidence, not a reading. */
export function countMeasurement(type: string, windows: Window[], counts: number[], days: number, url?: string): Measurement | null {
  if (counts.every((c) => c === 0)) return null;
  return {
    type, value: counts[0], timestamp: lastDay(windows[0]), windowDays: days, url,
    history: counts.slice(1).map((value, i) => ({ ts: lastDay(windows[i + 1]), value })).reverse(),
  };
}

// ---------- Text ----------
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
    .replace(/\/[a-z]{2,3}\/?$/, '').replace(/\.com\b/g, ' com').replace(/['’.]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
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

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Joining instructions, not news about the vendor: "held via Zoom", "using Microsoft Teams". */
const CONFERENCING = /\b(?:(?:Microsoft|MS)\s+Teams|Google\s+Meet|(?:via|by|on|through|using|over)\s+(?:the\s+)?(?:Zoom(?:Gov)?|(?:Cisco\s+)?Webex))\b/gi;
const COMPANY_CUE = /^(?:['’]s\b|,?\s+(?:Inc|Incorporated|Corp|Corporation|Co|Company|LLC|Ltd|PLC|N\.A|U\.?S\.?A?|International|Holdings|Group)\b)/i;

/**
 * Picks the texts that name the target, as opposed to mentioning it in passing somewhere in a long document.
 * Looks at all texts together: if a company's name also turns up in lowercase ("visa", "target"), it is an ordinary
 * word, and then only "Visa Inc." and the like count, not "Visa Waiver Program".
 */
export function aboutTarget(name: string, company: boolean, texts: string[]): boolean[] {
  const words = (company ? coreName(name) : phrase(name).replace(/[‘’]/g, "'")).split(/[\s,&-]+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')).filter((w, i) => w && !(company && i > 0 && /^and$/i.test(w)));
  if (words.length === 0) return texts.map(() => false);
  const parts = words.map(escaped);
  // Themes may be typed in the singular or plural.
  if (!company) parts.push(parts.pop()!.replace(/(?:ies|y)$/i, '(?:y|ies)').replace(/([^s)])s$|(?<=[^)])$/i, '$1s?'));
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${parts.join('[\\s,.&-]+(?:and\\s+)?')}(?![\\p{L}\\p{N}])`, 'giu');
  const isTool = phrase(name).replace(CONFERENCING, '').trim() === '';
  const hits = texts.map((t) => {
    const text = isTool ? t : t.replace(CONFERENCING, ' ');
    return [...text.matchAll(pattern)].map((m) => ({ lower: m[0] === m[0].toLowerCase() && /\p{L}/u.test(m[0]), cue: COMPANY_CUE.test(text.slice(m.index + m[0].length)) }));
  });
  if (!company) return hits.map((h) => h.length > 0);
  const ordinary = words.length === 1 && hits.some((h) => h.some((x) => x.lower));
  return hits.map((h) => h.some((x) => !x.lower && (!ordinary || x.cue)));
}

/** Leave `supports` out when the item backs every signal of its source. */
export const evidence = (source: SourceId, id: string, title: string, url: string, published: string | null, supports?: string[], highlight?: string): EvidenceItem =>
  ({ id: `${source}:${id}`, source, title: cleanTitle(title), url, published_at: published, external_id: id, ...(supports && { signal_types: supports }), ...(highlight && { highlight }) });
