import { z } from 'zod';
import { isCompany } from '@/lib/catalog/sources';
import { htmlToText, shorten } from './filing-text';
import { fetchJson } from './http';
import { fullDay, isEverydayTopic } from './sec-search';
import { type Agent, AgentIssue, DAY, evidence, isoDate, nameTokens, output, phrase, startOfDay } from './shared';
import { namePattern } from './text';

const searchSchema = z.object({
  errorcode: z.number().optional(),
  data: z.object({
    hitCount: z.number().optional(),
    oppHits: z.array(z.object({ id: z.coerce.string(), title: z.string(), agency: z.string().nullish(), openDate: z.string().nullish(), closeDate: z.string().nullish(), oppStatus: z.string() })),
  }),
});
/** Time enough to write an application, at the very least. */
const NOTICE_DAYS = 7;
/** Nobody closes old programs without an end date, so after this they are taken for forgotten. */
const STALE_DAYS = 730;

/** "04/05/2027" */
function parseDay(s: string | null | undefined): number | null {
  const [, m, d, y] = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s ?? '') ?? [];
  return y ? Date.UTC(Number(y), Number(m) - 1, Number(d)) : null;
}

export const grants: Agent = async (ctx) => {
  if (isCompany(ctx.mission.target_type)) throw new AgentIssue('not_applicable', 'open grants are listed by subject');
  if (ctx.entity.is_shared || ctx.entity.is_person) throw new AgentIssue('not_applicable', 'the name does not say what is meant');
  const topic = phrase(ctx.entity.name);
  const pattern = namePattern(topic, false);
  if (topic.length < 4 || !pattern) throw new AgentIssue('too_short', 'search phrase too short');
  if (isEverydayTopic(topic)) throw new AgentIssue('no_results', 'the word is in the titles of unrelated grants');
  const { data } = await fetchJson(ctx.http, 'https://api.grants.gov/v1/api/search2', searchSchema, {
    source: 'GRANTS', ttlSeconds: 12 * 3600, limit: { max: 20, windowSeconds: 60 }, method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctx.signal, timeoutMs: 6_000, retries: 1,
    // Unquoted, the words are looked for one by one and the best matches do not come first.
    body: JSON.stringify({ keyword: `"${topic}"`, oppStatuses: 'posted|forecasted', rows: 50 }),
  });
  const today = startOfDay(ctx.now);
  const seen = new Set<string>();
  const about = data.oppHits.map((h) => ({ ...h, title: htmlToText(h.title), closes: parseDay(h.closeDate), opened: parseDay(h.openDate) }))
    .filter((h) => {
      const key = nameTokens(h.title).join(' ');
      if (h.oppStatus !== 'posted' || !/^\d+$/.test(h.id) || h.title.search(pattern) < 0 || seen.has(key)) return false;
      if (h.closes === null ? h.opened === null || today - h.opened > STALE_DAYS * DAY : h.closes < today) return false;
      seen.add(key);
      return true;
    })
    // The ones to act on first; those that leave no time go last.
    .sort((a, b) => rank(a.closes) - rank(b.closes));
  function rank(closes: number | null) { return closes === null ? 1e15 : closes < today + NOTICE_DAYS * DAY ? 2e15 : closes; }
  if (about.length === 0) throw new AgentIssue('no_results', 'no open grant names it');

  const url = (id: string) => `https://www.grants.gov/search-results-detail/${id}`;
  const next = about.find((h) => h.closes !== null && h.closes >= today + NOTICE_DAYS * DAY)?.closes ?? null;
  const n = about.length;
  const day = isoDate(today);
  const title = `${n} open federal ${n === 1 ? 'grant has' : 'grants have'} “${topic}” in the title${next ? `; ${n === 1 ? 'it' : 'the next'} closes on ${fullDay(next)}` : ''}`;
  return output(ctx, [], [{
    ...evidence('GRANTS', `open-${day}`, title, url(about[0].id), new Date(today).toISOString()),
    record: {
      kind: 'grants_open', value: n, prior: null, unit: 'count', since: day, until: day,
      names: about.slice(0, 4).map((h) => ({ name: `${shorten(h.title, 140)} (${h.agency?.trim() ? `${h.agency.trim()}, ` : ''}${h.closes === null ? 'no closing date given' : `closes ${fullDay(h.closes)}`})`, url: url(h.id) })),
      ...(next && { due: { what: 'applications_close' as const, date: isoDate(next) } }),
    },
  }], [], data.oppHits.length);
};
