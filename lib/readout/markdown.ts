import { SOURCES } from '@/lib/catalog/sources';
import type { RunRecord } from '@/lib/types/contracts';
import { CHECK_WORDS } from './check-words';
import { type Brief, type Line, MOST_NAMES, shownFacts } from './brief';

/** The brief as text for an email, a document or a chat. */
export function briefToMarkdown(b: Brief, r: RunRecord, reader?: string, check?: { state: keyof typeof CHECK_WORDS | 'off'; problems: string[] }): string {
  const link = (text: string, url: string) => (url.startsWith('https://') || url.startsWith('http://')
    ? `[${text.replace(/[[\]\\<]/g, '')}](${url.replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29')).replace(/\s/g, encodeURIComponent)})` : text);
  const section = (title: string, rows: string[]) => (rows.length ? `## ${title}\n${rows.map((x) => `- ${x}`).join('\n')}\n` : '');
  const day = (iso: string | null) => (iso ? `, ${iso.slice(0, 10)}` : '');
  const line = (l: Line) => `${link(l.text, l.url)} (${l.source}${day(l.date)})`;
  const fact = (f: Brief['changes'][number]) => [`**${f.title}.**`, f.detail, f.names?.length && `${f.names.slice(0, MOST_NAMES).map((n) => `${n.url ? link(n.name, n.url) : n.name}${n.note ? ` (${n.note})` : ''}`).join('; ')}.`, f.quote && !f.title.includes(f.quote) && `“${f.quote}”`, f.soWhat && `So: ${f.soWhat}`, `(${[`${link(f.source, f.url)}${day(f.published)}`, ...(f.also ?? []).map((s) => link(s.label, s.url))].join('; ')})`].filter(Boolean).join(' ');
  const news = section('Recent news', b.news.map(line));
  return [
    `# ${b.headline}`,
    // A copy travels without the page, so the warning goes with it.
    check?.state === 'flagged' ? `> ${CHECK_WORDS.flagged}:\n${check.problems.map((p) => `> - ${p}`).join('\n')}\n> ${CHECK_WORDS.byAi}\n` : check && check.state !== 'off' && `> ${CHECK_WORDS[check.state === 'waiting' ? 'unchecked' : check.state]}\n`,
    b.shared && `Several companies are called ${b.name}. Check that this is the one you mean.\n`,
    b.typed && `Showing ${b.name} for “${b.typed}”.\n`,
    `${b.name}${b.parent ? `, part of ${b.parent}` : ''}, ${r.created_at.slice(0, 10)}\n`,
    b.asked && `Asked: “${b.asked}”\n`,
    r.evidence_mode === 'demo' ? '> Example with a made-up company. Not real evidence.\n' : '',
    `${b.summary}\n`,
    b.exhibit && `## ${b.exhibit.title}\n${b.exhibit.note}\n\n${[b.exhibit.table.head, b.exhibit.table.head.map(() => '---'), ...b.exhibit.table.rows].map((row) => `| ${row.map((c) => c.replaceAll('|', '/')).join(' | ')} |`).join('\n')}\n\n(${link(b.exhibit.source.label, b.exhibit.source.url)}${day(b.exhibit.source.date)})\n`,
    // The same order as the page: without facts from records, the news comes first.
    section(b.stepsTitle === 'Do this' && reader && !b.topic ? `Do this (${reader.toLowerCase()})` : b.stepsTitle, b.steps.map((x) => `**${x.label}:** ${x.text}`)),
    b.changes.length > 0 ? section('Why we say this', shownFacts(b).map(fact)) : news,
    b.sure && section('How sure we are', [`**The facts, ${b.sure.numbers.word.toLowerCase()}:** ${b.sure.numbers.why}.`, `**Our reading, ${b.sure.ours.word.toLowerCase()}:** ${b.sure.ours.why}.`, b.sure.unknown].filter(Boolean)),
    section('Look again when', b.signs.map((x) => `${x.text}${x.url ? ` (${link('source', x.url)})` : ''}`)),
    section('What else is going on (found on the web and written by an AI)', b.web.map(fact)),
    b.outlook && section(`What ${b.name} says comes next`, b.outlook.lines.map((x) => `“${x}” (${link('Results release', b.outlook!.url)}${day(b.outlook!.date)})`)),
    section('Key numbers', b.tiles.map((t) => `${t.label}: **${t.value}**${t.before ? `, ${t.before}` : ''}. ${t.period}.`)),
    b.changes.length > 0 && news,
    b.about ? `## ${b.topic ? 'What it is' : 'Who they are'}\n${b.about.text ? `${b.about.text} ` : ''}(${link('Wikipedia', b.about.url)})\n` : '',
    b.gap ? `${b.gap}\n` : '',
    b.filing && `Newest filing: ${line(b.filing)}\n`,
    section('Also on record', b.more.filter((f) => f.points > 0).map(fact)),
    section(b.topic ? 'Conditions right now' : 'Their industry in the US', b.around.map(line)),
    b.suppliers && section(b.suppliers.title, [...b.suppliers.rows.map((x) => `${x.name}: ${x.count}${x.isNew ? ' (new here)' : ''}`), `${b.suppliers.note} (${link('US Department of Labor', b.suppliers.url)})`]),
    b.sources.failed.length > 0 && `Did not answer: ${b.sources.failed.map((id) => SOURCES[id].provider).join(', ')}.\n`,
  ].filter(Boolean).join('\n');
}
