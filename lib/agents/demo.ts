import { SIGNAL_DEFS } from '@/lib/catalog/signals';
import { isCompany } from '@/lib/catalog/sources';
import { entityKey } from '@/lib/types/keys';
import type { EvidenceItem, Figure, Mission, ResolvedEntity, Said, SourceId } from '@/lib/types/contracts';
import { HttpError, sleep } from './http';
import { AgentIssue, type AgentOutput, DAY, evidence, type Measurement, output, startOfDay, windowDays } from './shared';

/**
 * Synthetic evidence. Each signal is one endless series per (entity, horizon): steps -12..-1 are the "usual"
 * range and step n is what snapshot n observes, so earlier snapshots become history for later ones and a
 * shift that persists gradually turns into the new normal.
 *
 * Timestamps: snapshot n is dated (9 - n) days before today, so even ten runs on one day each bring evidence
 * that is a day newer than the last, while its age stays within 0-9 days. From the tenth on, evidence is
 * dated today and only seconds apart, which the model rightly treats as nothing new.
 */
const HISTORY = 12;
const OLDEST_AGE_DAYS = 9;
/** The run count comes from the client and path() walks every step, so the walk stops here. */
const MAX_STEPS = 200;

export function demoTimestamp(now: Date, snapshot: number): number {
  const n = Math.max(0, Math.floor(snapshot) || 0);
  const age = Math.max(0, OLDEST_AGE_DAYS - n);
  return Math.min(startOfDay(now) - age * DAY + Math.max(0, n - OLDEST_AGE_DAYS) * 1000, Number(now));
}

/** FNV-1a with a final mix, returned as 0..1. */
export function hash01(...parts: Array<string | number>): number {
  let h = 0x811c9dc5;
  for (const c of parts.join('\u0001')) h = Math.imul(h ^ c.codePointAt(0)!, 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
}
/** Roughly normal with unit spread, bounded at about 2.4. */
const noise = (...seed: Array<string | number>) =>
  ([0, 1, 2, 3].reduce((s, i) => s + hash01(...seed, i), 0) - 2) * Math.sqrt(3);

type Shifts = Partial<Record<string, number>>;
/** How far each signal sits from its usual level, in units of its usual spread. */
export const STORYLINES = {
  growth: { revenue_growth: 2.4, operating_margin: 1.6, material_events: 0, news_velocity: 1.7, news_tone: 2, public_attention: 2, community_discussion: 1.4, hiring_mentions: 1.8, regulatory_activity: -0.8, open_source_activity: 1.5,
    leadership_changes: 0, restructuring_events: -0.3, deal_activity: 1.2, rd_intensity: 0.8, overhead_ratio: -0.6, restructuring_cost: -0.4, debt_level: -0.5, cash_level: 0.9, federal_awards: 1, vendor_staffing: 1.6 },
  recovery: { revenue_growth: 0.9, operating_margin: 1.1, material_events: -0.7, news_velocity: 0.3, news_tone: 1.2, public_attention: 0.5, community_discussion: 0.2, hiring_mentions: 0.8, regulatory_activity: -0.3, open_source_activity: 0.4,
    leadership_changes: -0.4, restructuring_events: -0.8, deal_activity: 0.2, rd_intensity: 0.2, overhead_ratio: -0.6, restructuring_cost: -0.9, debt_level: -0.4, cash_level: 0.6, federal_awards: 0.4, vendor_staffing: 0.6 },
  quiet: { revenue_growth: 0.1, operating_margin: -0.1, material_events: -0.2, news_velocity: -0.3, news_tone: 0.2, public_attention: -0.2, community_discussion: 0, hiring_mentions: 0.1, regulatory_activity: 0, open_source_activity: 0.1,
    leadership_changes: 0, restructuring_events: 0, deal_activity: 0.1, rd_intensity: 0, overhead_ratio: 0.1, restructuring_cost: 0, debt_level: -0.1, cash_level: 0.1, federal_awards: 0, vendor_staffing: 0.1 },
  reinvention: { revenue_growth: -0.4, operating_margin: -0.9, material_events: 2, news_velocity: 1.6, news_tone: 0.5, public_attention: 1.3, community_discussion: 1.1, hiring_mentions: 1.8, regulatory_activity: 0.2, open_source_activity: 1.6,
    leadership_changes: 1.8, restructuring_events: 1.3, deal_activity: 1.4, rd_intensity: 1.5, overhead_ratio: 0.5, restructuring_cost: 1.2, debt_level: 0.6, cash_level: -0.4, federal_awards: 0.2, vendor_staffing: 1.7 },
  cooling: { revenue_growth: -0.8, operating_margin: -0.4, material_events: -0.3, news_velocity: -1.1, news_tone: -0.5, public_attention: -1.3, community_discussion: -1, hiring_mentions: -1.1, regulatory_activity: 0.3, open_source_activity: -0.8,
    leadership_changes: -0.2, restructuring_events: 0.2, deal_activity: -0.8, rd_intensity: -0.6, overhead_ratio: 0.6, restructuring_cost: 0.2, debt_level: 0.2, cash_level: -0.3, federal_awards: -0.6, vendor_staffing: -1.1 },
  cost_squeeze: { revenue_growth: -1.9, operating_margin: -2.3, material_events: 1.7, news_velocity: -0.6, news_tone: -2, public_attention: -0.9, community_discussion: -0.6, hiring_mentions: -1.9, regulatory_activity: 0.7, open_source_activity: -0.7,
    leadership_changes: 1.1, restructuring_events: 2.2, deal_activity: -0.8, rd_intensity: -1.2, overhead_ratio: 1.5, restructuring_cost: 2, debt_level: 1.4, cash_level: -1.5, federal_awards: -0.5, vendor_staffing: -1.7 },
  regulatory_heat: { revenue_growth: -0.3, operating_margin: -0.9, material_events: 1.4, news_velocity: 1, news_tone: -2.1, public_attention: 0.6, community_discussion: 0.4, hiring_mentions: -0.4, regulatory_activity: 2.8, open_source_activity: -0.2,
    leadership_changes: 1.3, restructuring_events: 0.4, deal_activity: -0.3, rd_intensity: 0, overhead_ratio: 1.1, restructuring_cost: 0.5, debt_level: 0.3, cash_level: -0.4, federal_awards: 0, vendor_staffing: 0.5 },
} satisfies Record<string, Shifts>;
export type Storyline = keyof typeof STORYLINES;
const STORY_ORDER = Object.keys(STORYLINES) as Storyline[];

/** The guided samples each tell a different, recognisable story. */
const SAMPLE_STORIES: Record<string, Storyline> = {
  'northwind retail': 'growth', 'meridian bank': 'regulatory_heat', 'halden energy': 'cost_squeeze', 'corvus digital': 'growth',
  'cloud migration': 'reinvention', 'data engineering': 'cooling', 'payments regulation': 'regulatory_heat',
};
export const storylineOf = (key: string): Storyline =>
  SAMPLE_STORIES[key] ?? STORY_ORDER[Math.floor(hash01(key, 'story') * STORY_ORDER.length)];

/** The economy is the same whoever is being looked at. */
const MACRO: Shifts = {
  industrial_output: -0.6, services_job_openings: 0.5,
  sector_outlook: -0.5, sector_ai_use: 1.4, sector_job_openings: -0.3, it_services_jobs: 0.3, it_services_revenue: 0.6, equipment_orders: -0.2,
};

/** Usual level and spread, scaled to look like the real source. `floor` marks quantities that cannot go below it. */
const LEVELS: Record<string, { mean: number; sd: number; digits: number; floor?: number; scaled?: boolean }> = {
  revenue_growth: { mean: 5, sd: 1.6, digits: 1 }, operating_margin: { mean: 13, sd: 1.3, digits: 1 }, material_events: { mean: 3, sd: 0.9, digits: 0, floor: 0 },
  news_velocity: { mean: 0.02, sd: 0.003, digits: 4, floor: 0, scaled: true }, news_tone: { mean: -0.4, sd: 0.6, digits: 2 },
  industrial_output: { mean: 103, sd: 0.7, digits: 1 }, services_job_openings: { mean: 1290, sd: 70, digits: 0 },
  public_attention: { mean: 2400, sd: 260, digits: 0, floor: 0, scaled: true }, community_discussion: { mean: 24, sd: 4.5, digits: 0, floor: 0, scaled: true },
  hiring_mentions: { mean: 30, sd: 5, digits: 0, floor: 0, scaled: true }, regulatory_activity: { mean: 14, sd: 3, digits: 0, floor: 0 },
  open_source_activity: { mean: 46, sd: 7, digits: 0, floor: 0, scaled: true }, forum_discussion: { mean: 18, sd: 4, digits: 0, floor: 0 },
  leadership_changes: { mean: 2, sd: 1, digits: 0, floor: 0 }, restructuring_events: { mean: 1, sd: 0.9, digits: 0, floor: 0 }, deal_activity: { mean: 2, sd: 1, digits: 0, floor: 0 },
  rd_intensity: { mean: 6, sd: 0.5, digits: 1, floor: 0 }, overhead_ratio: { mean: 24, sd: 1, digits: 1, floor: 0 }, restructuring_cost: { mean: 1.2, sd: 0.4, digits: 2, floor: 0 },
  debt_level: { mean: 32, sd: 2.5, digits: 1, floor: 0 }, cash_level: { mean: 14, sd: 1.8, digits: 1, floor: 0 },
  federal_awards: { mean: 120, sd: 18, digits: 0, floor: 0, scaled: true }, vendor_staffing: { mean: 22, sd: 3.5, digits: 1, floor: 0, scaled: true },
  sector_outlook: { mean: 55, sd: 1.3, digits: 1 }, sector_ai_use: { mean: 26, sd: 1.6, digits: 1, floor: 0 }, sector_job_openings: { mean: 760, sd: 45, digits: 0, floor: 0 },
  it_services_jobs: { mean: 2370, sd: 12, digits: 0, floor: 0 }, it_services_revenue: { mean: 6, sd: 1.1, digits: 1 }, equipment_orders: { mean: 78000, sd: 1400, digits: 0, floor: 0 },
};

/** Distance from usual at steps 0..snapshot: most signals hold or fade slowly, a few take a real step. */
function path(seed: string, type: string, start: number, snapshot: number): number[] {
  const values = [start];
  for (let t = 1; t <= snapshot; t++) {
    const moves = hash01(seed, type, 'moves', t) < 0.3;
    values.push(values[t - 1] * 0.95 + noise(seed, type, 'step', t) * (moves ? 1.3 : 0.15));
  }
  return values;
}

/** Exactly zero mean and unit spread, so step 0 lands where the storyline says. */
function usual(seed: string, type: string): number[] {
  const raw = Array.from({ length: HISTORY }, (_, i) => noise(seed, type, 'history', i));
  const mean = raw.reduce((a, b) => a + b, 0) / HISTORY;
  const sd = Math.sqrt(raw.reduce((a, b) => a + (b - mean) ** 2, 0) / (HISTORY - 1));
  return raw.map((v) => (v - mean) / sd);
}

/** How loudly the story is told. The guided samples are kept clear of both extremes. */
const intensity = (key: string) => (key in SAMPLE_STORIES ? 1.3 : 0.8 + 0.9 * hash01(key, 'intensity'));

export function demoSeries(key: string, horizon: number, type: string, snapshot: number): number[] {
  const macro = MACRO[type] !== undefined;
  const seed = `${macro ? 'economy' : key}|${horizon}`;
  const story: Shifts = STORYLINES[storylineOf(key)];
  const start = macro ? MACRO[type]!
    : (story[type] ?? 0) * intensity(key) + noise(seed, type, 'start') * 0.3;
  const level = LEVELS[type];
  const size = level.scaled ? 0.4 + 2 * hash01(key, type, 'size') : 1;
  const steps = [...usual(seed, type), ...path(seed, type, start, Math.min(snapshot, MAX_STEPS))];
  return steps.slice(-1 - HISTORY).map((z) => {
    const v = Number(((level.mean + level.sd * z) * size).toFixed(level.digits));
    return level.floor === undefined ? v : Math.max(level.floor, v);
  });
}

const COMPANIES_ONLY = new Set<SourceId>(['EDGAR', 'USASPENDING', 'LCA']);
const NOT_IN_SAMPLES = new Set<SourceId>(['PEERS', 'SECSEARCH', 'LOBBYING', 'TRIALS', 'FDA', 'CPSC', 'NHTSA', 'GRANTS', 'CISA']);
const COULD_FAIL: SourceId[] = ['GDELT', 'WIKIMEDIA', 'HACKERNEWS', 'FEDREG', 'GITHUB'];
/** About a quarter of names lose one source, always the same one, so gaps in the evidence can be seen. */
export function unavailableSource(key: string): SourceId | null {
  if (key === 'halden energy') return 'HACKERNEWS';
  if (key in SAMPLE_STORIES || hash01(key, 'gap') >= 0.25) return null;
  return COULD_FAIL[Math.floor(hash01(key, 'gap source') * COULD_FAIL.length)];
}

const FRED_TITLES = ['Industrial production index, latest reading', 'Professional services job openings, latest reading'];
const SECTOR_TITLES = ['Survey of business conditions and AI use in the sector', 'Jobs in IT services and open jobs in the sector', 'IT services revenue and equipment orders'];
type Titles = { up: string[]; down: string[]; flat: string[] };
const TITLES: Partial<Record<SourceId, { lead: string } & Titles>> = {
  EDGAR: { lead: 'revenue_growth', up: ['Quarterly report shows faster revenue growth', 'Filing describes new investment plans'], down: ['Quarterly report shows slower revenue growth', 'Filing describes a cost reduction programme'], flat: ['Quarterly report in line with earlier periods', 'Filing with a routine announcement'] },
  GDELT: { lead: 'news_tone', up: ['Coverage of a well-received announcement', 'Interview about expansion plans', 'Analysis piece with a positive outlook'], down: ['Coverage of critical commentary', 'Article about mounting pressure', 'Analysis piece with a cautious outlook'], flat: ['Routine industry coverage'] },
  FRED: { lead: 'industrial_output', up: FRED_TITLES, down: FRED_TITLES, flat: FRED_TITLES },
  WIKIMEDIA: { lead: 'public_attention', up: ['Reference page with rising views'], down: ['Reference page with falling views'], flat: ['Reference page with steady views'] },
  HACKERNEWS: { lead: 'community_discussion', up: ['Busy thread comparing recent experience', 'Monthly hiring thread'], down: ['Short thread with few replies', 'Monthly hiring thread'], flat: ['Regular discussion thread', 'Monthly hiring thread'] },
  FEDREG: { lead: 'regulatory_activity', up: ['Proposed rule open for comment', 'Notice of a new reporting requirement', 'Final rule with a compliance date'], down: ['Routine notice'], flat: ['Routine notice', 'Meeting announcement'] },
  GITHUB: { lead: 'open_source_activity', up: ['New toolkit gaining followers', 'New integration project'], down: ['Small maintenance project'], flat: ['New example project'] },
  USASPENDING: { lead: 'federal_awards', up: ['Contract awards above earlier years'], down: ['Contract awards below earlier years'], flat: ['Contract awards in line with earlier years'] },
  SECTOR: { lead: 'sector_outlook', up: SECTOR_TITLES, down: SECTOR_TITLES, flat: SECTOR_TITLES },
  LCA: { lead: 'vendor_staffing', up: ['A vendor filed to place more people than before', 'A second vendor filed for the first time'], down: ['The largest vendor filed to place fewer people'], flat: ['Two vendors with steady filings'] },
};

/** Which signals a sample title backs, for sources with more than one; first match wins. */
const SUPPORTS: Array<[RegExp, string[]]> = [
  [/^Quarterly report/, ['revenue_growth', 'operating_margin', 'rd_intensity', 'overhead_ratio', 'restructuring_cost', 'debt_level', 'cash_level']], [/^Filing/, ['material_events', 'leadership_changes', 'restructuring_events', 'deal_activity']],
  [/^Industrial production/, ['industrial_output']], [/job openings/, ['services_job_openings']],
  [/^Survey/, ['sector_outlook', 'sector_ai_use']], [/^Jobs in IT/, ['it_services_jobs', 'sector_job_openings']], [/^IT services revenue/, ['it_services_revenue', 'equipment_orders']],
  [/hiring thread/, ['hiring_mentions']], [/thread/, ['community_discussion']],
];

/** Sample events worth pointing out, and what they can mean. */
const TELLING: Array<[RegExp, string]> = [
  [/cost reduction programme/, 'Expect a savings target.'], [/new investment plans/, 'There may be work to shape before it is tendered.'],
  [/^A vendor filed/, 'Probably working here already. Find out what it runs. Filings show plans, not contracts.'], [/^A second vendor/, 'It looks new here. Find out what it was brought in for.'],
];
/** What the sample filings announced, worded like the real thing. */
const ANNOUNCED: Array<[RegExp, string, (name: string) => string]> = [
  [/cost reduction programme/, '2.05', (n) => `On the date above, ${n} approved a cost reduction programme expected to save about $120 million a year and to affect roughly 900 positions.`],
  [/new investment plans/, '2.01', (n) => `${n} completed the purchase of a regional distribution business for about $240 million in cash.`],
];
const samplePlan = (name: string): Said[] => [
  { about: 'plan_what', text: `${name} will close two regional offices and bring its buying teams together in one place.` },
  { about: 'plan_cost', text: 'The plan is expected to result in pre-tax charges of approximately $90 million.' },
  { about: 'plan_when', text: 'The charges are expected to be recorded through fiscal 2028.' },
  { about: 'plan_savings', text: 'The plan is expected to save approximately $120 million a year.' },
];
/** Amounts that agree with the sample growth and margin. */
function demoFigures(measurements: Measurement[], timestamp: number): EvidenceItem[] {
  const value = (type: string, back = 0) => { const m = measurements.find((x) => x.type === type)!; return back === 0 ? m.value : m.history.at(-back)!.value; };
  const prior = 1.8e9;
  const now = prior * (1 + value('revenue_growth') / 100);
  const end = new Date(timestamp).toISOString().slice(0, 10);
  const item = (kind: Figure['kind'], label: string, a: number, b: number): EvidenceItem => ({
    ...evidence('EDGAR', `sample-${kind}-${end}`, `Sample: ${label} for the quarter`, '', end, [kind === 'sales' ? 'revenue_growth' : 'operating_margin']),
    figure: { kind, value: Math.round(a), prior: Math.round(b), change: (a / b - 1) * 100, currency: 'USD', period: 'quarter', end },
  });
  return [item('sales', 'Revenue', now, prior), item('operating_profit', 'Operating profit', now * value('operating_margin') / 100, prior * value('operating_margin', 4) / 100)];
}
const RIVAL_STAFFING: (typeof TITLES)[SourceId] = { lead: 'vendor_staffing', up: ['It filed to place more people at its clients'], down: ['It filed to place fewer people at its clients'], flat: ['Its client placements are steady'] };

function demoEvidence(source: SourceId, measurements: Measurement[], timestamp: number, rival: boolean, name: string): EvidenceItem[] {
  const titles = source === 'LCA' && rival ? RIVAL_STAFFING : TITLES[source];
  if (!titles) return [];
  const lead = measurements.find((m) => m.type === titles.lead)!;
  const mean = lead.history.reduce((s, p) => s + p.value, 0) / lead.history.length;
  const sd = Math.sqrt(lead.history.reduce((s, p) => s + (p.value - mean) ** 2, 0) / (lead.history.length - 1));
  const move = lead.value - mean;
  const tone = Math.abs(move) < 0.5 * sd ? 'flat' : move > 0 ? 'up' : 'down';
  const items = titles[tone].map((t, i): EvidenceItem => {
    const said = ANNOUNCED.find(([re]) => re.test(t));
    return { ...evidence(source, `sample-${new Date(timestamp).toISOString().slice(0, 10)}-${i + 1}`, `Sample: ${t}`, '', new Date(timestamp - i * DAY).toISOString(),
      SUPPORTS.find(([re]) => re.test(t))?.[1], TELLING.find(([re]) => re.test(t))?.[1]), ...(said && { event: said[1], quote: said[2](name) }), ...(said?.[1] === '2.05' && { said: samplePlan(name) }) };
  });
  return source === 'EDGAR' ? [...items, ...demoFigures(measurements, timestamp)] : items;
}

export interface DemoContext { entity: ResolvedEntity; mission: Mission; now: Date; snapshot: number; signal?: AbortSignal }

export async function runDemoAgent(source: SourceId, ctx: DemoContext): Promise<AgentOutput> {
  const key = entityKey(ctx.entity.key);
  // Staggered so progress is visible; the wait carries no meaning.
  if (process.env.SIGNAL_DEMO_DELAY !== '0') await sleep(250 + Math.floor(hash01(key, source, 'delay') * 1350), ctx.signal);
  if (NOT_IN_SAMPLES.has(source)) throw new AgentIssue('not_applicable', 'sample mode does not include this source');
  if (source === 'REDDIT') throw new AgentIssue('not_connected', 'sample mode does not include this source');
  // Same as with live evidence: a theme has no company filings.
  if (COMPANIES_ONLY.has(source) && !isCompany(ctx.mission.target_type)) throw new AgentIssue('not_applicable', 'these records exist for companies only');
  if (unavailableSource(key) === source) {
    throw new HttpError(hash01(key, 'gap kind') < 0.5 ? 'timeout' : 'rate_limited', 'simulated gap in sample evidence');
  }

  const snapshot = Math.max(0, Math.floor(ctx.snapshot) || 0);
  const timestamp = demoTimestamp(ctx.now, snapshot);
  const days = windowDays(ctx.mission.horizon_days);
  const measurements = SIGNAL_DEFS.filter((d) => d.source === source).map((d): Measurement => {
    const values = demoSeries(key, ctx.mission.horizon_days, d.signal_type, snapshot);
    const step = d.signal_type === 'material_events' ? 30 : source === 'EDGAR' || source === 'USASPENDING' || source === 'LCA' ? 91 : source === 'FRED' || source === 'SECTOR' ? 30 : days;
    return {
      type: d.signal_type, value: values[HISTORY], timestamp: new Date(timestamp).toISOString(), windowDays: step, ref: 'synthetic',
      history: values.slice(0, HISTORY).map((value, i) => ({ ts: new Date(timestamp - (HISTORY - i) * step * DAY).toISOString(), value })),
    };
  });
  return output(ctx, measurements, demoEvidence(source, measurements, timestamp, ctx.mission.target_type === 'competitor', ctx.entity.name), [], measurements.length * (HISTORY + 1));
}
