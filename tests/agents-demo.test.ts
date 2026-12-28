import assert from 'node:assert/strict';
import { test } from 'node:test';
import { outcomeOf, runAgents } from '@/lib/agents';
import { demoSeries, demoTimestamp, storylineOf, unavailableSource } from '@/lib/agents/demo';
import { TEMPLATES } from '@/lib/catalog/missions';
import { SIGNALS } from '@/lib/catalog/signals';
import { SOURCE_IDS, SOURCES } from '@/lib/catalog/sources';
import type { AgentResult, HorizonDays, Mission } from '@/lib/types/contracts';
import { DAY, mission, NOW, TODAY } from './fixtures/builders';

process.env.SIGNAL_DEMO_DELAY = '0';
const run = (name: string, snapshot = 0, over: Partial<Mission> = {}, now = NOW) =>
  runAgents({ entity: { key: name.toLowerCase(), name }, mission: mission({ target: name, ...over }), now, mode: 'demo', snapshot });
const values = (rs: AgentResult[]) => rs.map((r) => [r.signals.map((s) => s.raw_value), r.series.map((s) => s.points.map((p) => p.value))]);

/** Own yardstick, independent of the model: weighted, sign-aligned distance from usual. */
function lean(rs: AgentResult[]): number {
  let score = 0;
  for (const r of rs) {
    r.signals.forEach((s, i) => {
      const h = r.series[i].points.map((p) => p.value);
      const mean = h.reduce((a, b) => a + b, 0) / h.length;
      const sd = Math.sqrt(h.reduce((a, b) => a + (b - mean) ** 2, 0) / (h.length - 1));
      const src = SOURCES[r.agent as keyof typeof SOURCES];
      if (sd > 0) score += (SIGNALS[s.signal_type].polarity * (s.raw_value - mean) / sd * src.default_weight * src.base_reliability) / r.signals.length;
    });
  }
  return score;
}
const band = (x: number) => (Math.abs(x) < 0.45 ? 'steady' : `${Math.abs(x) < 1.15 ? 'early' : 'strong'}_${x > 0 ? 'momentum' : 'pressure'}`);

test('the same name, horizon and snapshot always give the same values, whatever the date', async () => {
  assert.deepEqual(values(await run('Alder Group', 3)), values(await run('Alder Group', 3, {}, new Date('2027-01-01T01:00:00Z'))));
  assert.notDeepEqual(values(await run('Alder Group', 3)), values(await run('Birch Group', 3)));
  assert.notDeepEqual(values(await run('Alder Group', 3)), values(await run('Alder Group', 3, { horizon_days: 30 })));
});

test('each snapshot turns the previous reading into history', async () => {
  const [a, b] = [await run('Alder Group', 2), await run('Alder Group', 3)];
  a.forEach((r, i) => r.signals.forEach((s, j) => assert.equal(b[i].series[j].points.at(-1)!.value, s.raw_value, s.signal_type)));
  const moved = a.flatMap((r, i) => r.signals.map((s, j) => s.raw_value !== b[i].signals[j].raw_value));
  assert.ok(moved.some(Boolean));
});

test('ten runs on one day each bring strictly newer days of evidence, at most nine days old and never in the future', () => {
  for (const now of [NOW, new Date('2026-06-10T00:00:00Z')]) {
    let previous = -Infinity;
    for (let n = 0; n < 10; n++) {
      const t = demoTimestamp(now, n);
      assert.ok(t >= previous + DAY, `snapshot ${n}`);
      assert.ok(t <= Number(now) && TODAY - t <= 9 * DAY);
      previous = t;
    }
    assert.ok(demoTimestamp(now, 500) >= previous && demoTimestamp(now, 500) <= Number(now));
  }
  assert.ok(demoTimestamp(new Date(Number(NOW) + DAY), 1) > demoTimestamp(NOW, 0));
  assert.equal(demoTimestamp(NOW, NaN), demoTimestamp(NOW, 0));
});

test('signals match the catalog, are finite, and history is ordered and older than the reading', async () => {
  for (const h of [30, 90, 180] as HorizonDays[]) {
    for (const r of await run('Cedar Group', 1, { horizon_days: h })) {
      r.signals.forEach((s, i) => {
        assert.equal(SIGNALS[s.signal_type].source, r.agent);
        assert.equal(s.unit, SIGNALS[s.signal_type].unit);
        assert.ok(Number.isFinite(s.raw_value));
        const ts = r.series[i].points.map((p) => p.ts);
        assert.equal(ts.length, 12);
        assert.deepEqual(ts, [...ts].sort());
        assert.ok(ts.at(-1)! < s.timestamp);
      });
    }
  }
});

test('sixty names spread over every band and none holds more than 60%', async () => {
  const words = 'Alder Birch Cedar Dune Ember Fjord Grove Harbor Indigo Juniper Kestrel Lumen Maple Nova Orchid Pine Quartz River Summit Tidal'.split(' ');
  const names = ['Group', 'Labs', 'Partners'].flatMap((s) => words.map((w) => `${w} ${s}`));
  const counts: Record<string, number> = {};
  for (const n of names) { const b = band(lean(await run(n))); counts[b] = (counts[b] ?? 0) + 1; }
  assert.deepEqual(Object.keys(counts).sort(), ['early_momentum', 'early_pressure', 'steady', 'strong_momentum', 'strong_pressure'], JSON.stringify(counts));
  assert.ok(Math.max(...Object.values(counts)) <= 36, JSON.stringify(counts));
  const gaps = names.filter((n) => unavailableSource(n.toLowerCase())).length;
  assert.ok(gaps >= 5 && gaps <= 25, `${gaps} names with a gap`);
});

test('guided samples lean both ways', async () => {
  const leans = Object.fromEntries(await Promise.all(TEMPLATES.map(async (t) => [t.sample, lean(await run(t.sample, 0, t.mission))])));
  assert.ok(leans['Northwind Retail'] > 0.5 && leans['Corvus Digital'] > 0.5, JSON.stringify(leans));
  assert.ok(leans['Halden Energy'] < -0.5 && leans['Meridian Bank'] < -0.5, JSON.stringify(leans));
  assert.ok(new Set(TEMPLATES.map((t) => storylineOf(t.sample.toLowerCase()))).size >= 4);
});

test('evidence is labelled as sample material and links nowhere', async () => {
  for (const r of await run('Northwind Retail')) {
    if (r.status === 'skipped') continue;
    assert.ok(r.evidence.length >= 1 && r.evidence.length <= (r.agent === 'EDGAR' ? 5 : 3), r.agent);
    for (const e of r.evidence) {
      assert.match(e.title, /^Sample: /);
      assert.equal(e.url, '');
    }
  }
});

test('every sample signal has evidence tagged for it, whichever way the story leans', async () => {
  for (const name of ['Northwind Retail', 'Meridian Bank', 'Corvus Digital', 'Birch Labs', 'Dune Group']) {
    for (const r of await run(name)) {
      for (const s of r.signals) {
        assert.ok(r.evidence.some((e) => !e.signal_types || e.signal_types.includes(s.signal_type)), `${name} ${s.signal_type}`);
      }
      const tags = r.evidence.flatMap((e) => e.signal_types ?? []);
      for (const t of tags) assert.equal(SIGNALS[t].source, r.agent);
      if (['EDGAR', 'FRED', 'HACKERNEWS'].includes(r.agent)) assert.ok(r.evidence.every((e) => e.signal_types?.length), r.agent);
    }
  }
});

test('an absurd run count costs no more than a normal one', () => {
  const start = performance.now();
  for (const type of Object.keys(SIGNALS)) assert.equal(demoSeries('x', 90, type, 1_000_000).length, 13);
  assert.ok(performance.now() - start < 500);
});

test('gaps are visible, explained and stable; themes have no filings', async () => {
  for (const n of [0, 5]) {
    const hn = (await run('Halden Energy', n)).find((r) => r.agent === 'HACKERNEWS')!;
    assert.ok(['failed', 'rate_limited'].includes(hn.status));
    assert.equal(hn.signals.length, 0);
    assert.ok(outcomeOf(hn).message);
  }
  const rs = await run('Cloud migration', 0, { target_type: 'offering' });
  assert.deepEqual(rs.map((r) => r.agent), SOURCE_IDS);
  assert.equal(rs[0].status, 'skipped');
  assert.match(outcomeOf(rs[0]).message!, /does not apply/i);
  assert.equal(rs.at(-1)!.status, 'skipped');
});

test('progress is staggered unless switched off', async () => {
  delete process.env.SIGNAL_DEMO_DELAY;
  try {
    const started = Date.now();
    const finished: number[] = [];
    await runAgents({ entity: { key: 'x1', name: 'x1' }, mission: mission(), now: NOW, mode: 'demo', snapshot: 0, onResult: () => { finished.push(Date.now() - started); } });
    assert.ok(finished[0] >= 240 && finished.at(-1)! <= 2500 && finished.at(-1)! - finished[0] > 100, finished.join(','));
  } finally { process.env.SIGNAL_DEMO_DELAY = '0'; }
});
