'use client';

import { clearLocal } from '@/lib/client/history';

/** Last resort if a page crashes, most likely over damaged saved data. */
export default function ErrorPage({ reset }: { reset(): void }) {
  return (
    <main className="splash"><div className="crash">
      <h1>This page could not load</h1>
      <p>Try again first. If it keeps happening, the briefs saved in this browser may be damaged, and clearing them will fix it.</p>
      <div className="acts">
        <button type="button" className="pri" onClick={reset}>Try again</button>
        <button type="button" className="sec" onClick={() => { clearLocal(); location.assign('/'); }}>Clear saved briefs</button>
      </div>
    </div></main>
  );
}
