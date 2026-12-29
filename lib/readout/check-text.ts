import type { RunRecord } from '@/lib/types/contracts';
import { buildBrief } from './brief';
import { briefToMarkdown } from './markdown';

/**
 * What the second reader is given: the part of the page taken from records, without links to save cost. Headlines are left out, and
 * so are web findings that only stand next to the records. Both are labelled on the page as somebody else's words. The reader's role
 * changes only fixed advice, so it does not call for another read.
 */
export function checkText(record: RunRecord): { typed: string; page: string } {
  const b = buildBrief(record);
  const page = briefToMarkdown({ ...b, news: [], web: b.study === 'adds' ? [] : b.web }, record).replace(/\]\([^)\s]*\)/g, ']');
  return { typed: record.mission.target.slice(0, 600), page: page.slice(0, 60_000) };
}
