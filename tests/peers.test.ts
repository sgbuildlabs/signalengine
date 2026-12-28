import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadPeers, median, parsePeers, type PeerData, peerGrowth } from '@/lib/agents/peers';
import type { Mission, ResolvedEntity } from '@/lib/types/contracts';
import { entity, fakeHttp, mission } from './fixtures/builders';

const NOW = new Date('2026-12-28T12:00:00Z');
const members = (n: number, from = 100) => Object.fromEntries(Array.from({ length: n }, (_, i) => [String(from + i), [i + 1, i, null, 1000 - i]]));
const data = (over: Record<string, Array<number | null>> = {}, n = 10): PeerData => parsePeers(JSON.stringify({
  built: '2026-12-28', source: 'x', extra: true, quarters: ['2026Q3', '2026Q2', '2026Q1'],
  groups: { shoes: { name: 'footwear brands', members: { 1: [-7.4, 2, 3, 5000], ...members(n), ...over } } },
  names: { 1: 'Nike', ...Object.fromEntries(Array.from({ length: n }, (_, i) => [String(100 + i), `Brand ${i}`])) },
}));
const nike = (over: Partial<ResolvedEntity> = {}) => entity('Nike', { cik: '0000000001', ...over });
function run(d: PeerData, e: ResolvedEntity = nike(), m: Partial<Mission> = {}, now = NOW) {
  const { http, calls } = fakeHttp(() => new Error('nothing is fetched'));
  return { calls, result: peerGrowth(async () => d)({ entity: e, mission: mission(m), now, http }) };
}
const code = (c: string) => (e: Error & { code?: string }) => e.code === c;

test('peers: own growth beside the median of the others, without a request', async () => {
  const { result, calls } = run(data());
  const r = await result;
  assert.equal(calls.length, 0);
  assert.deepEqual([r.status, r.signals.length, r.evidence.length, r.records_examined], ['success', 0, 1, 11]);
  const [item] = r.evidence;
  assert.equal(item.title, "Nike's sales fell 7% in the quarter around September 2026, while the middle company of 10 other footwear brands grew 6%");
  assert.match(item.url, /^https:\/\/www\.sec\.gov\/.*CIK=0000000001&/);
  const { names, ...rest } = item.record!;
  assert.deepEqual(rest, { kind: 'peers', value: -7.4, prior: 5.5, weighted: 5.4, unit: 'percent', of: 10, since: '2026-07-01', until: '2026-09-30' });
  // The three largest, then the fastest growing of the larger half.
  assert.deepEqual(names!.map((n) => [n.name, n.value]), [['Brand 0', 1], ['Brand 1', 2], ['Brand 2', 3], ['Brand 4', 5], ['Brand 3', 4]]);
});

test('peers: a takeover is not named as the fastest growing', async () => {
  const r = await run(data({ 104: [180, 1, 1, 996] })).result;
  assert.deepEqual(r.evidence[0].record!.names!.map((n) => n.name), ['Brand 0', 'Brand 1', 'Brand 2', 'Brand 3', 'Brand 5']);
});

test('peers: an older quarter when the newest is missing, for the company and the others alike, but no stale one', async () => {
  const r = await run(data({ 1: [null, 2, 3, 5000] })).result;
  assert.deepEqual([r.evidence[0].record!.value, r.evidence[0].record!.prior, r.evidence[0].record!.until], [2, 4.5, '2026-06-30']);
  await assert.rejects(run(data({ 1: [null, null, 3, 5000] })).result, code('no_results'));
  await assert.rejects(run(data({ 1: [null, 2, null, 5000] }), nike(), {}, new Date('2027-05-01')).result, code('no_results'));
  await assert.rejects(run(data({ 1: [-7, null, null, 5000] }), nike(), {}, new Date('2026-08-01')).result, code('no_results'));
});

test('peers: no middle with fewer than eight others, silent with fewer than five and for anyone who is in no group', async () => {
  const few = (await run(data({}, 7)).result).evidence[0];
  assert.deepEqual([few.record!.prior, few.record!.weighted, few.record!.of, few.record!.names!.length], [null, undefined, 7, 5]);
  assert.match(few.title, /next to 7 other /);
  await assert.rejects(run(data({}, 4)).result, code('no_results'));
  assert.equal((await run(data({}, 8)).result).evidence[0].record!.of, 8);
  await assert.rejects(run(data(), entity('Target Group', { cik: '0000000999' })).result, code('no_results'));
});

test('peers: a name alone never finds a company', async () => {
  for (const name of ['Target', 'Visa', 'Block', 'Delta Air Lines', 'Apollo', 'Stripe', 'Gap', 'Ford', 'Mercury', 'Nike']) {
    await assert.rejects(run(data(), entity(name, { cik: null })).result, code('not_applicable'));
    await assert.rejects(run(data(), entity(name)).result, code('not_applicable'));
  }
  await assert.rejects(run(data(), nike({ is_shared: true })).result, code('not_applicable'));
  await assert.rejects(run(data(), nike({ is_person: true })).result, code('not_applicable'));
  await assert.rejects(run(data(), nike(), { target_type: 'sector' }).result, code('not_applicable'));
});

test('peers: words for names in s and for hardly any change', async () => {
  const title = async (name: string, own: number) => (await run(data({ 1: [own, null, null, 5] }), nike({ name })).result).evidence[0].title;
  assert.match(await title("McDonald's", 0.4), /^McDonald's sales barely changed in/);
  assert.match(await title('UPS', 12.6), /^UPS's sales/);
  assert.match(await title('Starbucks', 12.6), /^Starbucks' sales grew 13% in/);
});

test('peers: a damaged file is refused', () => {
  assert.throws(() => parsePeers('{"quarters":["2026Q3"],"groups":{"a":{"name":"x","members":{"1":["7",2]}}},"names":{}}'));
  assert.throws(() => parsePeers('{"quarters":[],"groups":{},"names":{}}'));
  assert.throws(() => parsePeers('<html>'));
  assert.deepEqual([median([3, 1, 2]), median([4, 1, 2, 3])], [2, 2.5]);
});

test('peers: the file in data/ holds sensible groups', async () => {
  const d = await loadPeers();
  const groups = Object.values(d.groups);
  assert.ok(groups.length >= 40);
  const all = groups.flatMap((g) => Object.keys(g.members));
  assert.equal(new Set(all).size, all.length, 'a company belongs to one group');
  for (const g of groups) {
    assert.ok(g.name.length <= 55, g.name);
    assert.ok(Math.max(...d.quarters.map((_, i) => Object.values(g.members).filter((m) => m[i] !== null).length)) > 8, g.name);
    for (const [cik, m] of Object.entries(g.members)) {
      assert.equal(m.length, d.quarters.length + 1);
      assert.ok(m.slice(0, -1).every((x) => x === null || (x >= -90 && x <= 300)) && m.at(-1)! >= 50 && d.names[cik], cik);
    }
  }
  const fieldOf = (cik: number) => groups.find((g) => g.members[cik])?.name;
  assert.equal(fieldOf(829224), fieldOf(63908));
  assert.match(fieldOf(320187)!, /footwear/);
  assert.match(fieldOf(51143)!, /IT services/);
  // Banks are not compared by sales.
  assert.equal(fieldOf(19617), undefined);
});

test('peers: small companies, half a field and a purchase make no comparison', async () => {
  // Twelve of the size of a corner shop.
  await assert.rejects(run(data({ 1: [2, 2, 3, 5e6] })).result, code('no_results'));
  await assert.rejects(run(data({ 1: [160, 2, 3, 5000] })).result, code('no_results'));
  // The giant has not reported the newest quarter, so the one before is used.
  const r = await run(data({ 100: [null, 2, 3, 90_000] })).result;
  assert.equal(r.evidence[0].record!.until, '2026-06-30');
});
