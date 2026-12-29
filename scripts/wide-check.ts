/** Builds every saved brief again and lists each sentence without support. npx tsx scripts/wide-check.ts <folder> */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildBrief } from '@/lib/readout/brief';
import { checkClaims } from '@/lib/readout/claims';
import { learn } from '@/lib/readout/known';
import type { RunRecord } from '@/lib/types/contracts';

const folder = process.argv[2];
let [pages, wrong, bare] = [0, 0, 0];
for (const file of readdirSync(folder).filter((f) => f.endsWith('.json')).sort()) {
  const r = (JSON.parse(readFileSync(join(folder, file), 'utf8')) as RunRecord[])[0];
  if (!r) { console.log(`${file}: no brief`); continue; }
  const now = Date.parse(r.created_at);
  for (const goal of ['general', 'sell', 'buy', 'compete', 'join'] as const) {
    const b = buildBrief(r, goal);
    const k = learn(r, b.name, [...b.changes, ...b.more], now);
    pages++;
    if (goal === 'general' && !k.sales) { bare++; console.log(`${file}: no sales figure`); }
    for (const v of checkClaims(b, r, k)) { wrong++; console.log(`${file} ${goal} [${v.rule}] ${v.text}`); }
  }
}
console.log(`${pages} pages, ${wrong} sentences without support, ${bare} companies without a sales figure`);
process.exit(wrong ? 1 : 0);
