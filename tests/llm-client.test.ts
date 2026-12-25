import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { getLlmClient } from '@/lib/llm';
import { GeminiClient } from '@/lib/llm/gemini-client';
import { OpenAIClient } from '@/lib/llm/openai-client';

const NAMES = ['LLM_PROVIDER', 'LLM_AGENT_MODEL', 'LLM_ORCHESTRATOR_MODEL', 'GOOGLE_GENERATIVE_AI_API_KEY', 'GEMINI_API_KEY', 'OPENAI_API_KEY'];
const saved = Object.fromEntries(NAMES.map((n) => [n, process.env[n]]));
const setEnv = (values: Record<string, string>) => NAMES.forEach((n) => { if (values[n] === undefined) delete process.env[n]; else process.env[n] = values[n]; });
afterEach(() => setEnv(Object.fromEntries(Object.entries(saved).filter(([, v]) => v !== undefined)) as Record<string, string>));

const schema = { type: 'object', properties: { a: { type: 'string' } }, required: ['a'], additionalProperties: false };
const input = { system: 'be brief', messages: [{ role: 'system' as const, content: 'extra rule' }, { role: 'user' as const, content: 'hi' }] };

function stub(make: (attempt: number) => Response) {
  const calls: Array<{ url: string; headers: Headers; body: string }> = [];
  const fn = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), headers: new Headers(init?.headers), body: String(init?.body) });
    return make(calls.length);
  }) as typeof fetch;
  return { fn, calls };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const gemini = (text: string) => json({ candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 3, totalTokenCount: 10 } });
const openai = (text: string) => json({
  id: 'r1', created_at: 1, model: 'm1', object: 'response', status: 'completed',
  output: [{ type: 'message', role: 'assistant', id: 'x', status: 'completed', content: [{ type: 'output_text', text, annotations: [] }] }],
  usage: { input_tokens: 7, output_tokens: 3 },
});

test('no client unless provider, key and model are all set', () => {
  setEnv({});
  assert.equal(getLlmClient('agent'), null);
  setEnv({ LLM_PROVIDER: 'gemini', LLM_AGENT_MODEL: 'm1' });
  assert.equal(getLlmClient('agent'), null);
  setEnv({ LLM_PROVIDER: 'gemini', OPENAI_API_KEY: 'k', LLM_AGENT_MODEL: 'm1' });
  assert.equal(getLlmClient('agent'), null);
  setEnv({ LLM_PROVIDER: 'gemini', GEMINI_API_KEY: 'k', LLM_AGENT_MODEL: '  ' });
  assert.equal(getLlmClient('agent'), null);
  setEnv({ LLM_PROVIDER: 'other', GEMINI_API_KEY: 'k', LLM_AGENT_MODEL: 'm1' });
  assert.equal(getLlmClient('agent'), null);
});

test('selects the adapter by provider and the model by role', () => {
  setEnv({ LLM_PROVIDER: 'gemini', GEMINI_API_KEY: 'k', LLM_AGENT_MODEL: 'm1' });
  assert.ok(getLlmClient('agent') instanceof GeminiClient);
  assert.equal(getLlmClient('orchestrator'), null);
  setEnv({ LLM_PROVIDER: 'OpenAI', OPENAI_API_KEY: 'k', LLM_ORCHESTRATOR_MODEL: 'm2' });
  assert.ok(getLlmClient('orchestrator') instanceof OpenAIClient);
  assert.equal(getLlmClient('agent'), null);
});

for (const [name, Client, wire] of [['gemini', GeminiClient, gemini], ['openai', OpenAIClient, openai]] as const) {
  test(`${name}: sends system, schema and key; returns parsed JSON and usage`, async () => {
    const { fn, calls } = stub(() => wire('{"a":"b"}'));
    const r = await new Client({ apiKey: 'secret', model: 'm1', fetch: fn }).complete({ ...input, jsonSchema: schema });
    assert.deepEqual(r, { text: '{"a":"b"}', json: { a: 'b' }, usage: { inputTokens: 7, outputTokens: 3 }, model: 'm1' });
    assert.equal(calls.length, 1);
    assert.ok(calls[0].body.includes('be brief') && calls[0].body.includes('extra rule') && calls[0].body.includes('"required":["a"]'));
    assert.ok([calls[0].headers.get('x-goog-api-key'), calls[0].headers.get('authorization')].some((h) => h?.includes('secret')));
  });

  test(`${name}: prose instead of JSON comes back without json; plain calls return text`, async () => {
    const { fn } = stub(() => wire('not json'));
    const client = new Client({ apiKey: 'k', model: 'm1', fetch: fn });
    const structured = await client.complete({ ...input, jsonSchema: schema });
    assert.equal(structured.json, undefined);
    assert.equal(structured.text, 'not json');
    assert.equal((await client.complete(input)).text, 'not json');
  });

  test(`${name}: one retry on a server error, none on a bad key`, async () => {
    const down = stub(() => json({ error: { message: 'down', code: 503, status: 'UNAVAILABLE', type: 'server_error' } }, 503));
    await assert.rejects(new Client({ apiKey: 'k', model: 'm1', fetch: down.fn }).complete(input));
    assert.equal(down.calls.length, 2);
    const denied = stub(() => json({ error: { message: 'no', code: 401, status: 'UNAUTHENTICATED', type: 'auth' } }, 401));
    await assert.rejects(new Client({ apiKey: 'k', model: 'm1', fetch: denied.fn }).complete(input));
    assert.equal(denied.calls.length, 1);
  });
}
