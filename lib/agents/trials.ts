import { z } from 'zod';
import { isCompany } from '@/lib/catalog/sources';
import type { EvidenceItem } from '@/lib/types/contracts';
import { shorten } from './filing-text';
import { fetchJson, type HttpOptions } from './http';
import { isOwnName, legalNameOf, requireOrganisation, searchName } from './lobbying';
import { makesDrugsOrDevices, isHospitalOrUniversity, tradeOf } from './recalls';
import { type Agent, type AgentContext, AgentIssue, DAY, describeError, evidence, isoDate, nameTokens, output, phrase } from './shared';

const API = 'https://clinicaltrials.gov/api/v2';
const studiesSchema = z.object({
  totalCount: z.number().optional(), nextPageToken: z.string().nullish(),
  studies: z.array(z.object({
    protocolSection: z.object({
      identificationModule: z.object({ nctId: z.string().regex(/^NCT\d{8}$/), briefTitle: z.string().nullish() }),
      statusModule: z.object({
        overallStatus: z.string().nullish(), whyStopped: z.string().nullish(),
        studyFirstPostDateStruct: z.object({ date: z.string() }).nullish(), lastUpdatePostDateStruct: z.object({ date: z.string() }).nullish(),
        completionDateStruct: z.object({ date: z.string() }).nullish(),
      }).nullish(),
      sponsorCollaboratorsModule: z.object({ leadSponsor: z.object({ name: z.string().nullish() }).nullish() }).nullish(),
      designModule: z.object({ phases: z.array(z.string()).nullish() }).nullish(),
      conditionsModule: z.object({ conditions: z.array(z.string()).nullish(), keywords: z.array(z.string()).nullish() }).nullish(),
    }),
  })),
});
const versionSchema = z.object({ dataTimestamp: z.string().regex(/^\d{4}-\d{2}-\d{2}/) });
type Study = z.infer<typeof studiesSchema>['studies'][number]['protocolSection'];

const PAGE_SIZE = 1000;
const LATE = (s: Study) => s.designModule?.phases?.includes('PHASE3') ?? false;
const idOf = (s: Study) => s.identificationModule.nctId;
const link = (s: Study) => ({ name: shorten(s.identificationModule.briefTitle?.trim() || idOf(s), 160), url: `https://clinicaltrials.gov/study/${idOf(s)}` });
const newest = (date: (s: Study) => string | undefined) => (a: Study, b: Study) => (date(b) ?? '').localeCompare(date(a) ?? '');
const posted = (s: Study) => s.statusModule?.studyFirstPostDateStruct?.date;
const updated = (s: Study) => s.statusModule?.lastUpdatePostDateStruct?.date;
const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** These run most of their trials under the names of firms they own (Janssen, Hoffmann-La Roche), so a count under their own name would mislead. */
const RUNS_UNDER_OTHER_NAMES = new Set(['johnson johnson', 'roche']);

/** Partners are left out: only the lead sponsor decides about a trial. */
export const ledBy = (ctx: Pick<AgentContext, 'entity'>, studies: Study[], arms: boolean) =>
  studies.filter((s) => { const name = s.sponsorCollaboratorsModule?.leadSponsor?.name; return !!name && isOwnName(ctx.entity, name, arms); });

/**
 * Stopped within the year before `until`. The register gives no day of stopping. An ended trial states when it was over; old ones
 * are updated for years. One on hold or never begun has only the day its entry last changed.
 */
export function stoppedSince(studies: Study[], since: string, until: string): Study[] {
  return studies.filter((s) => {
    const at = s.statusModule?.overallStatus === 'TERMINATED' ? s.statusModule.completionDateStruct?.date : updated(s);
    // Some give a month only.
    return !!at && (at.length === 7 ? at >= since.slice(0, 7) : at >= since) && at <= until;
  });
}
/** The reason as filed. Not when it names somebody: people are not reported on here. */
export function reasonOf(s: Study): string | null {
  const text = s.statusModule?.whyStopped?.replace(/\s+/g, ' ').trim();
  return !text || text.length < 8 || /\b(?:Dr|Prof|Professor|Mr|Mrs|Ms)\b\.?\s+\p{Lu}|\bP\.?I\.?\b|investigator|\bM\.?D\b|Ph\.?D/u.test(text) ? null : shorten(text, 220);
}

const HEALTH = /\b(?:disease|disorder|syndrome|illness|infection|cancer|carcinoma|tumou?rs?|leuka?emia|lymphoma|melanoma|diabetes|obesity|dementia|stroke|asthma|arthritis|vaccin\w*|(?:gene|cell|immuno|radio|chemo|hormone|car[- ]t)[ -]?therap(?:y|ies)|medical condition|medications?|drugs?|pharmac\w*|clinical trials?|oncology|cardiology|neurology|depression|autism|epilepsy|hypertension|malaria|hiv|covid(?:-19)?|influenza)\b/i;
const TREATMENT = /\b(?:\w*therap(?:y|ies)|vaccin\w*|medications?|drugs?)$/i;
const stem = (w: string) => w.replace(/s$/, '');
/** Whether most trials found are about the subject. A register searched by meaning always finds something. */
export function isAboutTopic(topic: string, studies: Study[]): boolean {
  const wanted = nameTokens(topic.replace(/['’]s\b/g, '')).map(stem);
  const hits = studies.filter((s) => {
    const have = new Set(nameTokens([s.identificationModule.briefTitle ?? '', ...(s.conditionsModule?.conditions ?? []), ...(s.conditionsModule?.keywords ?? [])].join(' ').replace(/['’]s\b/g, '')).map(stem));
    return wanted.every((w) => have.has(w));
  }).length;
  return wanted.length > 0 && studies.length >= 5 && hits * 2 >= studies.length;
}

export const trials: Agent = async (ctx) => {
  const { entity, mission } = ctx;
  const topic = !isCompany(mission.target_type) || !!entity.is_topic;
  let arms = false;
  if (topic) {
    if (mission.target_type === 'regulation' || mission.target_type === 'geography' || !HEALTH.test(`${entity.name}. ${entity.description ?? ''}`)) {
      throw new AgentIssue('not_applicable', 'trials are looked up for health subjects only');
    }
  } else {
    requireOrganisation(ctx);
    const trade = await tradeOf(ctx);
    arms = makesDrugsOrDevices(trade);
    if (!arms && !isHospitalOrUniversity(trade)) throw new AgentIssue('not_applicable', 'trials are run by drug and device makers, hospitals and universities');
    if (RUNS_UNDER_OTHER_NAMES.has(nameTokens(legalNameOf(entity) ?? entity.name).join(' '))) throw new AgentIssue('no_results', 'most of its trials are registered under other names');
  }
  const opts: HttpOptions = { source: 'TRIALS', ttlSeconds: 86_400, limit: { max: 40, windowSeconds: 60 }, signal: ctx.signal, timeoutMs: 7_000, retries: 1 };
  const search = (params: Record<string, string>) =>
    fetchJson(ctx.http, `${API}/studies?${new URLSearchParams({ countTotal: 'true', sort: 'StudyFirstPostDate:desc', ...params })}`, studiesSchema, opts);
  // The register asks everybody who quotes it to say how old the data are.
  const version = fetchJson(ctx.http, `${API}/version`, versionSchema, { ...opts, ttlSeconds: 6 * 3600 }).then((v) => v.dataTimestamp.slice(0, 10));
  const examined = (n: number, list: unknown[]) => n + list.length;

  if (topic) {
    const subject = phrase(entity.name);
    // Searched for as a treatment, "gene therapy" also brings "gene-related" and "therapy". Only a title that says it is sure.
    const titled = TREATMENT.test(subject);
    const field = titled ? 'titles' : 'cond';
    const wanted = titled ? `"${subject}"` : subject;
    const query = { [`query.${field}`]: wanted, 'filter.overallStatus': 'RECRUITING' };
    const [all, late, until] = await Promise.all([
      search({ ...query, pageSize: '50', fields: 'NCTId,BriefTitle,Condition,Keyword' }),
      search({ ...query, 'filter.advanced': 'AREA[Phase]PHASE3', pageSize: '20', fields: 'NCTId,BriefTitle,Phase,StudyFirstPostDate,Condition,Keyword' }), version,
    ]);
    const studies = all.studies.map((s) => s.protocolSection);
    const total = all.totalCount ?? 0;
    if (total === 0 || !isAboutTopic(subject, studies)) throw new AgentIssue('no_results', 'no trials clearly about this subject');
    const item = evidence('TRIALS', 'recruiting', `${plural(total, 'clinical trial')} ${titled ? `with “${subject}” in the title` : `on ${subject}`} ${total === 1 ? 'is' : 'are'} recruiting, ${(late.totalCount ?? 0).toLocaleString('en-US')} of them late-stage, as of ${day(until)}`,
      `https://clinicaltrials.gov/search?${new URLSearchParams({ [field]: wanted, aggFilters: 'status:rec' })}`, until);
    const about = late.studies.map((s) => s.protocolSection).filter((s) => isAboutTopic(subject, Array.from({ length: 5 }, () => s)));
    item.record = { kind: 'trials', value: total, prior: null, unit: 'count', since: until, until, ...(about.length && { names: about.slice(0, 3).map(link) }) };
    return output(ctx, [], [item], [], examined(studies.length, late.studies));
  }

  const lead = { 'query.lead': searchName(entity) };
  const from = isoDate(Number(ctx.now) - 400 * DAY);
  const [open, ended, until] = await Promise.all([
    search({ ...lead, 'filter.overallStatus': 'RECRUITING', pageSize: String(PAGE_SIZE), fields: 'NCTId,BriefTitle,LeadSponsorName,Phase,StudyFirstPostDate' }),
    search({ ...lead, 'filter.overallStatus': 'TERMINATED,SUSPENDED,WITHDRAWN', 'filter.advanced': `AREA[LastUpdatePostDate]RANGE[${from},MAX]`, pageSize: String(PAGE_SIZE),
      fields: 'NCTId,BriefTitle,LeadSponsorName,Phase,OverallStatus,WhyStopped,LastUpdatePostDate,CompletionDate' }).catch((e: unknown) => describeError(e).text),
    version,
  ]);
  const since = isoDate(Date.parse(until) - 364 * DAY);
  const items: EvidenceItem[] = [];
  const errors: string[] = [];
  const page = (params: Record<string, string>) => `https://clinicaltrials.gov/search?${new URLSearchParams({ lead: searchName(entity), ...params })}`;

  const recruiting = ledBy(ctx, open.studies.map((s) => s.protocolSection), arms);
  if (open.nextPageToken) errors.push('incomplete: more trials than one reply holds');
  else if (recruiting.length > 0) {
    const late = recruiting.filter(LATE).sort(newest(posted));
    const item = evidence('TRIALS', 'recruiting', `${entity.name} leads ${plural(recruiting.length, 'clinical trial')} recruiting now${late.length ? `, ${late.length.toLocaleString('en-US')} of them late-stage` : ''}, as of ${day(until)}`,
      page({ aggFilters: 'status:rec' }), until);
    item.record = { kind: 'trials', value: recruiting.length, prior: null, unit: 'count', since: until, until, ...(late.length && { names: late.slice(0, 3).map(link) }) };
    items.push(item);
  }
  if (typeof ended === 'string') errors.push(ended);
  else if (ended.nextPageToken) errors.push('incomplete: more stopped trials than one reply holds');
  else {
    const stopped = stoppedSince(ledBy(ctx, ended.studies.map((s) => s.protocolSection), arms), since, until);
    if (stopped.length > 0) {
      const order = newest((s) => s.statusModule?.completionDateStruct?.date);
      // Late-stage first. Each reason goes with the trial in the same place, and nobody needs the same reason twice.
      const ranked = [...stopped].sort((a, b) => Number(LATE(b)) - Number(LATE(a)) || order(a, b));
      const reasoned = ranked.filter((s, i) => reasonOf(s) && ranked.findIndex((o) => reasonOf(o) === reasonOf(s)) === i);
      const told = (reasoned.length ? reasoned : ranked).slice(0, 3);
      const reasons = told.flatMap((s) => reasonOf(s) ?? []);
      const item = evidence('TRIALS', 'stopped', `${entity.name} reported ${plural(stopped.length, 'clinical trial')} as ended early, paused or withdrawn in the 12 months to ${day(until)}`, page({ aggFilters: 'status:ter sus wit' }), until);
      item.record = { kind: 'trials', value: stopped.length, prior: null, unit: 'count', since, until, names: told.map(link), ...(reasons.length && { words: reasons }) };
      items.push(item);
    }
  }
  return output(ctx, [], items, errors, open.studies.length + (typeof ended === 'string' ? 0 : ended.studies.length));
};
