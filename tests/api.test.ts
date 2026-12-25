import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { POST as stream } from '../app/api/runs/stream/route';
import { GET as drain } from '../app/api/worker/drain/route';
import { GET as list } from '../app/api/runs/route';
import { POST as intent } from '../app/api/intent/route';
import { parseMemory } from '../lib/api/schemas';
import { emptyMemory } from '../lib/types/keys';

before(() => { process.env.SIGNAL_DEMO_DELAY = '0'; for (const k of ['SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'LLM_PROVIDER', 'CRON_SECRET']) delete process.env[k]; });
const mission = { role: 'client_partner', business_situation: 'qbr', target_type: 'client', target: 'Northwind Retail', business_question: 'growth', horizon_days: 90, selected_dimensions: ['account_growth'] };
const post = (body: unknown, ip = 'a') => new Request('http://x/api', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'x-forwarded-for': ip } });

test('stream sends events, then the record, then done', async () => {
  const res = await stream(post({ mission, evidence_mode: 'demo' }));
  assert.equal(res.status, 200);
  const lines = (await res.text()).trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(lines.at(-2).type, 'record');
  assert.equal(lines.at(-1).event.kind, 'done');
  assert.equal(lines.at(-1).event.seq, lines.filter((l) => l.type === 'event').length - 1);
});
test('bad input gets a plain 400', async () => {
  for (const body of ['{', { mission: { ...mission, target: ' ' } }, { mission: { ...mission, horizon_days: 45 } }, {}, { mission: { ...mission, selected_dimensions: [] } }]) {
    assert.equal((await stream(post(body, 'b'))).status, 400);
  }
});
test('one visitor cannot hammer the endpoint', async () => {
  let last = 0;
  for (let i = 0; i < 21; i++) last = (await stream(post('{', 'c'))).status;
  assert.equal(last, 429);
});
test('memory from the browser is validated', () => {
  assert.deepEqual(parseMemory({ beliefs: { k: { mean: 'x', var: 1, last_obs_ts: null } } }), emptyMemory());
  assert.deepEqual(parseMemory({ ...emptyMemory(), run_count: 3 }).run_count, 3);
  assert.deepEqual(parseMemory(undefined), emptyMemory());
});
test('worker and saved-run routes are closed without configuration', async () => {
  assert.equal((await drain(new Request('http://x', { headers: { authorization: 'Bearer undefined' } }))).status, 401);
  assert.equal((await list(new Request('http://x'))).status, 404);
});
test('intent falls back to rules without a model', async () => {
  const body = await (await intent(post({ text: 'QBR with Meridian Bank', role: 'client_partner' }, 'd'))).json();
  assert.equal(body.mission.target, 'Meridian Bank');
  assert.equal(body.method, 'rules');
});
