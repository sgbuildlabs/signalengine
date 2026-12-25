import { HORIZONS, QUESTIONS, ROLES, SITUATIONS } from '@/lib/catalog/missions';
import type { RunRecord } from '@/lib/types/contracts';

/** Brief for pasting into a QBR deck, email or account plan. */
export function readoutToMarkdown(r: RunRecord): string {
  const { mission: m, readout: o } = r;
  const bullets = (xs: string[]) => xs.map((x) => `- ${x}`).join('\n');
  const section = (title: string, body: string) => (body ? `## ${title}\n${body}\n` : '');
  const links = r.evidence.filter((e) => e.url.startsWith('https://')).slice(0, 8);
  return [
    `# ${o.headline}`,
    `${SITUATIONS[m.business_situation].label} for ${ROLES[m.role].label}. ${QUESTIONS[m.business_question].label} ${HORIZONS[m.horizon_days].label}. ${new Date(r.created_at).toISOString().slice(0, 10)}.\n`,
    r.evidence_mode === 'demo' ? '> Built on sample data. Not real evidence.\n' : '',
    r.modification ? `> What-if view: ${r.modification.label}.\n` : '',
    `${o.bottom_line}\n`,
    section('What it means for you', o.role_implication),
    section('Confidence', `${o.confidence_text}\n${bullets(o.confidence_reasons)}`),
    section('What is moving', bullets(o.dimensions.map((d) => `**${d.label}: ${d.state.toLowerCase()}.** ${d.rationale}`))),
    section('What changed since last time', bullets(o.what_changed)),
    section('Ask next', bullets(o.next_checks)),
    section('What would change this view', bullets(o.would_change)),
    section('Sources', bullets(links.map((e) => `[${e.title.replace(/[[\]\\<]/g, '')}](${e.url.replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29')).replace(/\s/g, encodeURIComponent)})`))),
    'Directional intelligence, not advice.',
  ].filter(Boolean).join('\n');
}
