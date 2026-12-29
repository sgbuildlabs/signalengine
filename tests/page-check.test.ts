import assert from 'node:assert/strict';
import { before, mock, test } from 'node:test';
import Anthropic from '@anthropic-ai/sdk';
import { POST } from '../app/api/check/route';
import { CHECK_MODEL, checkPage } from '../lib/llm/page-check';
import { buildBrief } from '../lib/readout/brief';
import { checkText } from '../lib/readout/check-text';
import { CHECK_WORDS } from '../lib/readout/check-words';
import { briefToMarkdown } from '../lib/readout/markdown';
import type { RunRecord } from '../lib/types/contracts';
import saved from './fixtures/briefs.json';

const record = (saved as unknown as Record<string, RunRecord>)[Object.keys(saved)[0]];
before(() => { for (const k of ['SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'VERCEL', 'CHECK_PER_DAY', 'ANTHROPIC_API_KEY']) delete process.env[k]; });

/** Stands in for the model: keeps what was sent and answers with `text`. */
function model(text: string, stop = 'end_turn', status = 200) {
  const sent: Array<Record<string, any>> = [];
  const client = new Anthropic({ apiKey: 'test', maxRetries: 0, fetch: async (_url, init) => {
    sent.push(JSON.parse(String(init!.body)));
    return new Response(JSON.stringify(status === 200
      ? { id: 'm', type: 'message', role: 'assistant', model: CHECK_MODEL, content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text }], stop_reason: stop, usage: { input_tokens: 1, output_tokens: 1 } }
      : { type: 'error', error: { type: 'authentication_error', message: 'no' } }), { status, headers: { 'content-type': 'application/json' } });
  } });
  return { client, sent };
}

test('the model is given what was typed and the page, and its problems come back', async () => {
  const { client, sent } = model(JSON.stringify({ problems: [' Check the name. ', '', 'a', 'b', 'c'] }));
  assert.deepEqual(await checkPage('Jack in the Box', 'page text', client), ['Check the name.', 'a', 'b']);
  assert.equal(sent[0].model, CHECK_MODEL);
  assert.match(sent[0].messages[0].content, /<typed>Jack in the Box<\/typed>[\s\S]*page text/);
  assert.equal(sent[0].output_config.format.type, 'json_schema');
});
test('an answer that was cut off or refused is not a clean page', async () => {
  for (const stop of ['max_tokens', 'refusal']) assert.equal(await checkPage('x', 'page', model('{"problems":[]}', stop).client).catch(() => null), null);
});

const post = (body: unknown) => POST(new Request('http://x/api/check', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));
const request = { typed: 'Nike', page: 'A page long enough to be worth reading, with facts.' };

test('without a key the page is said to be unchecked', async () => {
  assert.deepEqual(await (await post(request)).json(), { ok: true, problems: null });
});
test('a failing model means unchecked, and the day has a limit', async () => {
  process.env.ANTHROPIC_API_KEY = 'test';
  const asked = mock.method(globalThis, 'fetch', async () => new Response('{}', { status: 401 }));
  const warned = mock.method(console, 'warn', () => undefined);
  mock.method(console, 'info', () => undefined);
  try {
    assert.equal((await (await post(request)).json()).problems, null);
    assert.ok(!JSON.stringify(warned.mock.calls.map((c) => c.arguments)).includes('Nike'));
    process.env.CHECK_PER_DAY = '0';
    const before = asked.mock.callCount();
    assert.equal((await (await post(request)).json()).problems, null);
    assert.equal(asked.mock.callCount(), before);
    assert.equal((await post({ typed: 'Nike', page: 'short' })).status, 400);
  } finally { delete process.env.ANTHROPIC_API_KEY; delete process.env.CHECK_PER_DAY; mock.restoreAll(); }
});

test('the checker reads the page without links or headlines', () => {
  const { typed, page } = checkText(record);
  assert.equal(typed, record.mission.target);
  assert.ok(page.includes(buildBrief(record).headline));
  assert.doesNotMatch(page, /\]\(http|## Recent news/);
});
test('a copy of the page carries the warning', () => {
  const b = buildBrief(record);
  assert.match(briefToMarkdown(b, record, undefined, { state: 'flagged', problems: ['Check the year.'] }), new RegExp(`> ${CHECK_WORDS.flagged}:\\n> - Check the year\\.`));
  for (const state of ['waiting', 'unchecked'] as const) assert.ok(briefToMarkdown(b, record, undefined, { state, problems: [] }).includes(`> ${CHECK_WORDS.unchecked}`));
  assert.doesNotMatch(briefToMarkdown(b, record, undefined, { state: 'off', problems: [] }), /checked|reviewer/);
});
test('web research that only stands next to the records does not call for a second read', () => {
  const study = { headline: 'What the web says', why: 'Because.', findings: [{ title: 'A finding', detail: 'Something happened.', kind: 'change', sources: [{ title: 'Page', url: 'https://example.com/a', date: '2026-06-01' }] }], actions: [], watch: [], unknown: '', made_at: '2026-06-01T00:00:00Z' };
  let tried = 0;
  for (const r of Object.values(saved as unknown as Record<string, RunRecord>)) {
    const later = { ...r, research: study as unknown as RunRecord['research'] };
    if (buildBrief(later).study !== 'adds') continue;
    tried++;
    assert.deepEqual(checkText(later), checkText(r));
  }
  assert.ok(tried > 0, 'no saved brief where the study only adds');
});
