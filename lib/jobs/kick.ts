import { after } from 'next/server';
import { runWorker } from './worker';

let last = 0;
/** Drains the queue once the response is sent. Claims are atomic, so extra kicks are harmless; the gap keeps them cheap. */
export function kickWorker(minGapMs = 0): void {
  if (Date.now() - last < minGapMs) return;
  last = Date.now();
  after(async () => {
    try { if ((await runWorker()).paused > 0) await runWorker(); } catch (error) { console.error(error); }
  });
}
