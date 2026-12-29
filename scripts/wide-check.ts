/** Builds every saved brief again and lists each sentence without support. npx tsx scripts/wide-check.ts <folder> */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildBrief } from '@/lib/readout/brief';
import { checkClaims } from '@/lib/readout/claims';
import { diagnose, learn } from '@/lib/readout/point';
import { contact } from '@/lib/readout/steps';
import type { RunRecord } from '@/lib/types/contracts';

const folder = process.argv[2];
let [pages, wrong, bare] = [0, 0, 0];
for (const file of readdirSync(folder).filter((f) => f.endsWith('.json')).sort()) {
  const r = (JSON.parse(readFileSync(join(folder, file), 'utf8')) as RunRecord[])[0];
  if (!r) { console.log(`${file}: no brief`); continue; }
  const now = Date.parse(r.created_at);
  for (const goal of ['general', 'sell', 'buy', 'compete', 'join'] as const) {
    const b = buildBrief(r, goal);
    // A sales card can carry a sentence of the release. The figure is still that of the report.
    const facts = [...b.changes, ...b.more].map((f) => (f.id === 'sales' && /in the (?:quarter|year) to/.test(f.detail ?? '') ? { ...f, source: 'SEC filing' } : f));
    const k = learn(r, b.name ?? r.entity.name, facts, now);
    pages++;
    if (goal === 'general' && !k.sales) { bare++; console.log(`${file}: no sales figure`); }
    for (const v of checkClaims(b as never, k, facts, diagnose(k, facts, now), goal === 'sell' ? contact(k, now).day : now)) { wrong++; console.log(`${file} ${goal} [${v.rule}] ${v.text}`); }
  }
}
console.log(`${pages} pages, ${wrong} sentences without support, ${bare} companies without a sales figure`);
process.exit(wrong ? 1 : 0);
