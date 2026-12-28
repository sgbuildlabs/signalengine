import type { Research } from '@/lib/types/contracts';
import type { Fact } from './brief';
import type { Goal } from './brief-copy';
import type { Sign, Sure } from './point';
import type { Step } from './steps';
import { monthYear } from './words';

const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return 'Web page'; } };
/** A finding about a subject can be a harm or a step forward, which is not the same as falling or rising. */
const TOPIC_TAGS = { good: 'Progress', hard: 'Risk', ask: 'Worth knowing' };

/** The findings of the web study in the same shape as facts from records. */
export const webFacts = (w: Research, topic: boolean): Fact[] => w.findings.map((f, i) => ({
  id: `web-${i}`, kind: 'web', points: w.findings.length - i + 1, tone: f.tone, tag: topic ? TOPIC_TAGS[f.tone] : undefined, title: f.title, detail: f.detail || null, quote: null, soWhat: null,
  published: f.date, date: f.date, source: host(f.sources[0].url), url: f.sources[0].url, also: f.sources.slice(1).map((s) => ({ label: host(s.url), url: s.url })), by: 'WEB', lead: null, follow: null,
}));

/** Steps for this reader first, then those for anyone. */
export function webSteps(w: Research, goal: Goal, topic: boolean): Step[] {
  const pick = (reader: string) => w.actions.filter((a) => a.reader === reader);
  const own = topic || goal === 'general' ? [] : pick(goal);
  return [...own, ...pick('anyone')].filter((a, i, all) => all.findIndex((b) => b.label === a.label) === i).slice(0, 3).map(({ label, text }) => ({ label, text }));
}

export function webSure(w: Research): Sure {
  const sites = new Set(w.findings.flatMap((f) => f.sources.map((s) => host(s.url)))).size;
  const newest = w.findings.map((f) => f.date ?? '').sort().at(-1);
  // An AI read the pages, so this is never called solid.
  return {
    reading: w.why, unknown: w.unknown && `Still open: ${w.unknown}`, ours: { word: sites >= 4 && w.findings.length >= 4 ? 'Fair' : 'Thin', why: 'an AI read the pages and wrote this. Open the source before you rely on it' },
    numbers: { word: sites >= 4 && w.findings.length >= 4 ? 'Fair' : 'Thin', why: `${w.findings.length} findings from ${sites === 1 ? 'one website' : `${sites} websites`}${newest ? `, the newest from ${monthYear(`${newest}T00:00:00Z`)}` : ''}` },
  };
}
const fullDay = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
export const webSigns = (w: Research): Sign[] => w.watch.map((x) => ({ text: `${fullDay(x.date)}: ${x.text}.`, date: x.date, url: x.url }));

/** A brief is shown from anywhere it was kept, so what cannot be read is left out and does not break the page. */
export const readable = (w: Research | undefined): Research | null => (w && typeof w.headline === 'string' && typeof w.why === 'string' && typeof w.unknown === 'string'
  && [w.findings, w.actions, w.watch].every(Array.isArray) && w.findings.length > 0 && w.findings.every((f) => typeof f?.title === 'string' && Array.isArray(f.sources) && typeof f.sources[0]?.url === 'string') ? w : null);
