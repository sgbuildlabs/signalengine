import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Mission } from '@/lib/types/contracts';
import { parseFollowUp, type FollowUp } from '@/lib/llm/follow-up';

const mission: Mission = {
  role: 'client_partner', business_situation: 'account_review', target_type: 'client', target: 'Unilever',
  business_question: 'growth', horizon_days: 90, selected_dimensions: ['account_growth'],
};
const only = (...groups: string[]) => ({ kind: 'only', groups }) as FollowUp;
const exclude = (...groups: string[]) => ({ kind: 'exclude', groups }) as FollowUp;
const horizon = (horizon_days: 30 | 90 | 180): FollowUp => ({ kind: 'horizon', horizon_days });
const compare = (target: string, target_type?: Mission['target_type']): FollowUp => ({ kind: 'compare', target, ...(target_type && { target_type }) });
const ask = (question: Mission['business_question']): FollowUp => ({ kind: 'compare_question', question });
const k = (kind: 'why' | 'would_change' | 'what_changed' | 'reset' | 'unknown'): FollowUp => ({ kind });

const cases: Array<[string, FollowUp]> = [
  ['ignore the news', exclude('news')],
  ['without filings and macro', exclude('macro', 'filings')],
  ['everything except news', exclude('news')],
  ['ignore vendor staffing', exclude('vendors')],
  ['without contracts and sector', exclude('contracts', 'sector')],
  ['without the vendors', exclude('vendors')],
  ['only federal contracts', only('contracts')],
  ['contracts only', only('contracts')],
  ['why did they drop the incumbent?', k('why')],
  ['why would they cut vendors?', k('why')],
  ['why not the sector?', k('why')],
  ['what if they do not renew the contract?', k('unknown')],
  ['show me vendor risk', k('unknown')],
  ['focus on contract renewal', k('unknown')],
  ['exclude industry news', exclude('news')],
  ['without vendor news', exclude('news')],
  ['exclude sector regulation', exclude('regulation')],
  ['all but filings', exclude('filings')],
  ['take out the hacker news stuff', exclude('community')],
  ['what if we ignore the economy?', exclude('macro')],
  ['drop reddit and github', exclude('community', 'innovation')],
  ['no news', exclude('news')],
  ['just filings', only('filings')],
  ['Filings only', only('filings')],
  ['nothing but filings', only('filings')],
  ['only filings, not news', only('filings')],
  ['no news, only filings', only('filings')],
  ['only news and regulation', only('regulation', 'news')],
  ['show me the filings', only('filings')],
  ['based on filings alone, what does it look like', only('filings')],
  ["don't ignore the news", k('unknown')],
  ['not just filings', k('unknown')],
  ['ignore everything', k('unknown')],
  ['exclude filings, news, economy, attention, community, regulation, innovation, contracts, sector and vendors', k('unknown')],
  ['compare with Contoso', compare('Contoso')],
  ['compare with contoso', compare('contoso')],
  ['compare with healthcare', compare('healthcare', 'sector')],
  ['compare with cloud migration', compare('cloud migration', 'offering')],
  ['what about Infosys?', compare('Infosys', 'competitor')],
  ['compare Unilever and Nestle', compare('Nestle')],
  ['how does this compare to Procter & Gamble?', compare('Procter & Gamble')],
  ['vs Nestle', compare('Nestle')],
  ['what about Nestle?', compare('Nestle')],
  ['compare with Contoso over 6 months', compare('Contoso')],
  ['compare with 3M', compare('3M')],
  ['compare with Unilever', k('unknown')],
  ['compare', k('unknown')],
  ['what about the weather', k('unknown')],
  ['how about risk?', ask('risk')],
  ['compare growth with risk', ask('risk')],
  ['compare with competitors', ask('competitive_pressure')],
  ['is regulation tightening', ask('regulatory_pressure')],
  ['make it 6 months', horizon(180)],
  ['make it 180', horizon(180)],
  ['over the next 30 days', horizon(30)],
  ['longer view', horizon(180)],
  ['shorter', horizon(30)],
  ['why?', k('why')],
  ['why this', k('why')],
  ['how did you get this', k('why')],
  ["what's driving this", k('why')],
  ['why does news matter', k('why')],
  ['how confident are you', k('why')],
  ['what would change your mind', k('would_change')],
  ['what could prove this wrong', k('would_change')],
  ['what if you’re wrong', k('would_change')],
  ["what's different since last time", k('what_changed')],
  ['what changed?', k('what_changed')],
  ['compare with last time', k('what_changed')],
  ['anything new?', k('what_changed')],
  ['start over', k('reset')],
  ['use all sources', k('reset')],
  ['back to the original', k('reset')],
  ['', k('unknown')],
  ['asdf qwer', k('unknown')],
  ['hello', k('unknown')],
  ['write me a poem', k('unknown')],
  ['what is the capital of France', k('unknown')],
];

test('reads follow-up phrasings', () => {
  assert.ok(cases.length >= 30);
  for (const [text, want] of cases) assert.deepEqual(parseFollowUp(text, mission), want, text);
});

test('longer and shorter stop at the ends of the scale', () => {
  assert.deepEqual(parseFollowUp('longer', { ...mission, horizon_days: 180 }), horizon(180));
  assert.deepEqual(parseFollowUp('shorter', { ...mission, horizon_days: 30 }), horizon(30));
  assert.deepEqual(parseFollowUp('longer', { ...mission, horizon_days: 30 }), horizon(90));
});

test('long hostile input stays fast', () => {
  const start = performance.now();
  for (const chunk of ['what would could change ', 'compare with ', 'ignore only ', 'over the next ']) parseFollowUp(chunk.repeat(20000), mission);
  assert.ok(performance.now() - start < 2000);
});
