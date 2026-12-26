import type { RunRecord } from '@/lib/types/contracts';
import { type Brief, type Line, midSentence } from './brief';

/** The brief as text for an email, a document or a chat. */
export function briefToMarkdown(b: Brief, r: RunRecord, newsCredit = ''): string {
  const link = (text: string, url: string) => (url.startsWith('https://') || url.startsWith('http://')
    ? `[${text.replace(/[[\]\\<]/g, '')}](${url.replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29')).replace(/\s/g, encodeURIComponent)})` : text);
  const section = (title: string, rows: string[]) => (rows.length ? `## ${title}\n${rows.map((x) => `- ${x}`).join('\n')}\n` : '');
  const day = (iso: string | null) => (iso ? `, ${iso.slice(0, 10)}` : '');
  const line = (l: Line) => `${link(l.text, l.url)} (${l.source}${day(l.date)})`;
  const fact = (f: Brief['changes'][number]) => [`**${f.title}.**`, f.detail, f.quote && `“${f.quote}”`, b.summary.includes(f.soWhat) ? null : f.soWhat, `(${link(f.source, f.url)}${day(f.date)})`].filter(Boolean).join(' ');
  return [
    `# ${b.headline}`,
    `${b.name}, ${r.created_at.slice(0, 10)}\n`,
    r.evidence_mode === 'demo' ? '> Example with a made-up company. Not real evidence.\n' : '',
    `${b.summary}\n`,
    section('What changed', b.changes.map(fact)),
    section('Ask this', b.questions.map((q) => (q.because ? `${q.text} (because: ${midSentence(q.because)})` : q.text))),
    section('Key numbers', b.tiles.map((t) => `${t.label}: **${t.value}**${t.before ? `, ${t.before}` : ''}. ${t.period}.`)),
    section('Recent news', b.news.map(line)),
    newsCredit && `${newsCredit}\n`,
    b.about ? `## Who they are\n${b.about.text} (${link('Wikipedia', b.about.url)})\n` : '',
    section('Also on record', b.more.filter((f) => f.points > 0).map(fact)),
    section('Their industry', b.around.map(line)),
    b.gap ? `${b.gap}\n` : '',
  ].filter(Boolean).join('\n');
}
