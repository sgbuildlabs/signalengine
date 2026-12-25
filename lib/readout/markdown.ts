import { HORIZONS, QUESTIONS, ROLES, SITUATIONS } from '@/lib/catalog/missions';
import type { EvidenceItem, RunRecord } from '@/lib/types/contracts';

/** Brief for pasting into a QBR deck, email or account plan. */
export function readoutToMarkdown(r: RunRecord): string {
  const { mission: m, readout: o } = r;
  const bullets = (xs: string[]) => xs.map((x) => `- ${x}`).join('\n');
  const section = (title: string, body: string) => (body ? `## ${title}\n${body}\n` : '');
  const link = (e: EvidenceItem) => `[${e.title.replace(/[[\]\\<]/g, '')}](${e.url.replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29')).replace(/\s/g, encodeURIComponent)})`;
  const events = r.evidence.filter((e) => e.highlight && !r.modification?.exclude_sources.includes(e.source));
  // One link per source first, then second links and so on, so no source crowds out the others.
  const turn = new Map<string, number>();
  const links = r.evidence.filter((e) => e.url.startsWith('https://') && !events.includes(e))
    .map((e) => { const n = turn.get(e.source) ?? 0; turn.set(e.source, n + 1); return { e, n }; })
    .sort((a, b) => a.n - b.n).slice(0, 8).map(({ e }) => e);
  return [
    `# ${o.headline}`,
    `${SITUATIONS[m.business_situation].label} for ${ROLES[m.role].label}. ${QUESTIONS[m.business_question].label} ${HORIZONS[m.horizon_days].label}. ${new Date(r.created_at).toISOString().slice(0, 10)}.\n`,
    r.evidence_mode === 'demo' ? '> Built on sample data. Not real evidence.\n' : '',
    r.modification ? `> What-if view: ${r.modification.label}.\n` : '',
    `${o.bottom_line}\n`,
    section('What it means for you', o.role_implication),
    section('Confidence', `${o.confidence_text}\n${bullets(o.confidence_reasons)}`),
    section('What is moving', bullets(o.dimensions.map((d) => `**${d.label}: ${d.state.toLowerCase()}.** ${d.rationale}`))),
    section('Know before you walk in', bullets(events.map((e) => `${e.published_at ? `${e.published_at.slice(0, 10)}: ` : ''}${e.url.startsWith('https://') ? link(e) : e.title}. ${e.highlight}`))),
    section('What changed since last time', bullets(o.what_changed)),
    section('Ask next', bullets(o.next_checks)),
    section('What would change this view', bullets(o.would_change)),
    section('Sources', bullets(links.map(link))),
    'Directional intelligence, not advice.',
  ].filter(Boolean).join('\n');
}
