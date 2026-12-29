import { expect, type Page, test } from '@playwright/test';

const h1 = (page: Page) => page.getByRole('heading', { level: 1 });
const changed = (page: Page) => page.getByRole('heading', { name: 'Why we say this' });
const box = (page: Page) => page.getByLabel('Company, industry or topic');
async function search(page: Page, text: string, title = text) {
  await box(page).fill(text);
  await page.keyboard.press('Enter');
  await expect(page.locator('.brief .meta strong')).toHaveText(title, { timeout: 20_000 });
}
async function openExample(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'See an example brief' }).click();
  await expect(changed(page)).toBeVisible({ timeout: 20_000 });
}

test('the example shows a whole brief in plain words', async ({ page }) => {
  await openExample(page);
  await expect(h1(page)).toContainText('Northwind Retail');
  await expect(page.getByText('This is an example with a made-up company.')).toBeVisible();
  for (const name of ['Why we say this', 'Do this', 'How sure we are', 'Look again when']) await expect(page.getByRole('heading', { name })).toBeVisible();
  for (const name of ['Key numbers', 'Recent news', 'Who they are']) await expect(page.locator('.further summary', { hasText: name })).toBeVisible();
  await expect(page.locator('.exhibit')).toBeVisible();
  await page.locator('.exhibit summary').click();
  expect(await page.locator('.exhibit tbody tr').count()).toBeGreaterThanOrEqual(2);
  expect(await page.locator('.changes ol > li').count()).toBeGreaterThanOrEqual(2);
  expect(await page.locator('.questions dt').count()).toBeGreaterThanOrEqual(2);
  expect(await page.locator('main').innerText()).not.toMatch(/z-score|sigma|ephemeral|supabase|mission|EWMA|CUSUM|undefined|NaN|\[object/i);
});

test('a name or a sentence is enough, and the reason for asking picks what to do', async ({ page }) => {
  await page.goto('/');
  await search(page, 'Interview at Meridian Bank next week', 'Meridian Bank');
  await expect(page.locator('.goal select')).toHaveValue('join');
  const before = await page.locator('.questions dl').innerText();
  await page.locator('.goal select').selectOption('sell');
  await expect(page.locator('.questions dl')).not.toHaveText(before);
  await page.reload();
  await expect(page.locator('.goal select')).toHaveValue('sell');
});

test('an industry or a topic works as well as a company', async ({ page }) => {
  await page.goto('/');
  await search(page, 'Renewable energy');
  await expect(page.locator('.further summary', { hasText: 'What it is' })).toBeVisible();
  await expect(page.locator('.goal')).toHaveCount(0);
});

test('a brief survives a reload and is listed at the start until removed', async ({ page }) => {
  await openExample(page);
  const headline = await h1(page).innerText();
  await page.reload();
  await expect(h1(page)).toHaveText(headline);
  await page.getByRole('button', { name: 'Signal Engine' }).click();
  await expect(page.getByRole('heading', { name: 'Your recent briefs' })).toBeVisible();
  await expect(page.locator('.recent li')).toHaveCount(1);
  page.on('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Remove Northwind Retail' }).click();
  await expect(page.locator('.recent')).toHaveCount(0);
});

test('two names can be put side by side', async ({ page }) => {
  await openExample(page);
  // A real name next to the made-up example would get made-up figures.
  await expect(page.getByLabel('Put Northwind Retail next to')).toHaveCount(0);
  await search(page, 'Meridian Bank');
  await page.getByLabel('Put Meridian Bank next to').fill('x');
  await page.keyboard.press('Enter');
  await expect(page.locator('#compare-problem')).toBeInViewport();
  await page.getByLabel('Put Meridian Bank next to').fill('Halden Energy');
  await page.keyboard.press('Enter');
  await expect(h1(page)).toHaveText('Meridian Bank next to Halden Energy', { timeout: 20_000 });
  await expect(page.getByText('Sample figures, not real evidence.')).toBeVisible();
  await page.reload();
  await expect(h1(page)).toHaveText('Meridian Bank next to Halden Energy');
  await page.getByRole('button', { name: 'Open the Halden Energy brief' }).click();
  await expect(page.locator('.brief .meta strong')).toHaveText('Halden Energy');
});

test('the brief can be copied with its sources', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openExample(page);
  await page.getByRole('button', { name: 'Copy brief' }).click();
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain('## Why we say this');
  expect(text).toContain('## Do this');
  expect(text).toContain('Not real evidence');
});

test('empty and unclear requests are explained, not failed', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Get the brief' }).click();
  await expect(page.locator('.ask .problem')).toHaveText('Type a company, an industry or a topic.');
  await expect(box(page)).toHaveAttribute('aria-invalid', 'true');
});

test('a server failure offers a way back', async ({ page }) => {
  await page.route('**/api/runs/stream', (r) => r.fulfill({ status: 500, json: { ok: false, error: 'Something went wrong on our side. Please try again.' } }));
  await page.goto('/');
  await page.getByRole('button', { name: 'See an example brief' }).click();
  await expect(h1(page)).toHaveText('That did not finish');
  await page.unroute('**/api/runs/stream');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(changed(page)).toBeVisible({ timeout: 20_000 });
});

test('nothing scrolls sideways', async ({ page }) => {
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  await page.goto('/');
  expect(await overflow()).toBeLessThanOrEqual(0);
  await openExample(page);
  for (const d of await page.locator('details > summary').all()) await d.click();
  expect(await overflow()).toBeLessThanOrEqual(0);
});

test('a new brief starts at the top with focus on its heading', async ({ page }) => {
  await openExample(page);
  await page.getByText('Where this came from').scrollIntoViewIfNeeded();
  await search(page, 'Meridian Bank');
  await expect(h1(page)).toBeInViewport();
  await expect(h1(page)).toBeFocused();
});

test('back, forward and stop never lose a brief', async ({ page }) => {
  await openExample(page);
  await search(page, 'Meridian Bank');
  await page.goBack();
  await expect(page.locator('.brief .meta strong')).toHaveText('Northwind Retail');
  await page.goBack();
  await expect(h1(page)).toHaveText('What are you looking into?');
  await page.goForward();
  await expect(page.locator('.brief .meta strong')).toHaveText('Northwind Retail');
  await page.route('**/api/runs/stream', () => undefined);
  await box(page).fill('Halden Energy');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.locator('.brief .meta strong')).toHaveText('Northwind Retail');
});

test('damaged saved data does not lock anyone out', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => { localStorage.setItem('signal-engine:runs:v1', '[{"run_id":"x","readout":{},"model":{}}]'); localStorage.setItem('signal-engine:memory:v1', '"oops"'); });
  await openExample(page);
});

test('a slow search never replaces what was opened since', async ({ page }) => {
  await openExample(page);
  await page.getByRole('button', { name: 'Signal Engine' }).click();
  let answer = () => undefined as void;
  await page.route('**/api/intent', async (r) => { await new Promise<void>((go) => { answer = go; }); await r.continue().catch(() => undefined); });
  await box(page).fill('Halden Energy');
  await page.keyboard.press('Enter');
  await page.locator('.recent .open').click();
  answer();
  await page.waitForTimeout(500);
  await expect(page.locator('.brief .meta strong')).toHaveText('Northwind Retail');
});

test('the skip link moves focus without losing a running search', async ({ page }) => {
  await page.route('**/api/runs/stream', () => undefined);
  await page.goto('/');
  await page.getByRole('button', { name: 'See an example brief' }).click();
  await expect(h1(page)).toHaveText('Reading up on Northwind Retail');
  await page.locator('.skip').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#stage')).toBeFocused();
  await expect(h1(page)).toHaveText('Reading up on Northwind Retail');
});

test('a link to a brief that is not here says so, and blocked storage does not stop the app', async ({ page }) => {
  await page.goto('/?run=abc');
  await expect(page.getByText('That brief is not saved in this browser.')).toBeVisible();
  await page.addInitScript(() => { Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } }); });
  await openExample(page);
  await expect(page.getByText('Your browser could not save this brief.')).toBeVisible();
});

test('news is fetched for a real brief, credited, and never saved', async ({ page }) => {
  await openExample(page);
  // Turn the saved example into a real one without headlines, as when no news source answered.
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      const text = localStorage.getItem(key)!;
      if (!text.includes('"evidence_mode":"demo"')) continue;
      const runs = JSON.parse(text);
      for (const r of runs) { r.evidence_mode = 'live'; r.evidence = r.evidence.filter((e: { source: string }) => e.source !== 'GDELT'); }
      localStorage.setItem(key, JSON.stringify(runs));
    }
  });
  await page.route('**/api/news', (r) => r.fulfill({ json: { ok: true, headlines: [{ title: 'Northwind Retail opens a store', url: 'https://www.news.example/a', date: '2026-12-20T00:00:00.000Z' }] } }));
  await page.reload();
  await page.locator('.further summary', { hasText: 'Recent news' }).click();
  await expect(page.getByText('Northwind Retail opens a store')).toBeVisible();
  await expect(page.getByText(/Parallel web search/)).toHaveCount(1);
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain('opens a store');
});

test('without facts from records the news leads, and nothing is called quiet', async ({ page }) => {
  await openExample(page);
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      const text = localStorage.getItem(key)!;
      if (!text.includes('"evidence_mode":"demo"')) continue;
      const runs = JSON.parse(text);
      for (const r of runs) {
        Object.assign(r, { evidence_mode: 'live', evidence: [], raw_signals: [], series: [] });
        Object.assign(r.entity, { typed: 'northwnd', wikipedia_title: null, cik: null });
        for (const s of r.sources) s.status = 'no_data';
      }
      localStorage.setItem(key, JSON.stringify(runs));
    }
  });
  await page.route('**/api/news', (r) => r.fulfill({ json: { ok: true, answered: true, headlines: [{ title: 'Northwind Retail opens a store', url: 'https://www.news.example/a', date: '2026-12-20T00:00:00.000Z' }] } }));
  await page.reload();
  await expect(h1(page)).toHaveText('Nothing found on record for Northwind Retail');
  await expect(page.locator('.news.lead')).toContainText('Northwind Retail opens a store');
  await expect(changed(page)).toHaveCount(0);
  await expect(page.locator('.questions')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Look up “northwnd” as a topic instead' })).toBeVisible();
});

test('the terms are one step from the search, and every page carries the notices the data services require', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.legal')).toContainText('This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.');
  await expect(page.locator('.legal')).toContainText('This product uses the Census Bureau Data API but is not endorsed or certified by the Census Bureau.');
  await expect(page.locator('.legal')).toContainText('BLS.gov cannot vouch for the data');
  await page.getByText('By looking up a name you agree to the terms and privacy page.').getByRole('link').click();
  await expect(h1(page)).toHaveText('Terms and privacy');
  await expect(page.getByText('you also agree to be bound by the FRED® API Terms of Use')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your privacy' })).toBeVisible();
  await expect(page.locator('main a[href^="mailto:"]')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('link', { name: 'Signal Engine' }).click();
  await expect(box(page)).toBeVisible();
});

test('printing opens what is folded, and closes it again', async ({ page }) => {
  await openExample(page);
  const open = () => page.locator('details[open]').count();
  const before = await open();
  await page.evaluate(() => dispatchEvent(new Event('beforeprint')));
  expect(await open()).toBe(await page.locator('details').count());
  await page.evaluate(() => dispatchEvent(new Event('afterprint')));
  expect(await open()).toBe(before);
});

const finding = (n: number, tone: string) => ({ title: `Finding ${n} with a figure of ${n}0%`, detail: 'One sentence that says what the page reported and when.', date: '2026-12-01', tone, sources: [{ url: `https://www.paper${n}.example/story`, title: 'Story' }] });
const STUDY = {
  headline: 'Keep the final purchase approval yourself', why: 'Agents can be steered into wrong purchases.', unknown: 'Real losses are not known.', made_at: '2026-12-28T00:00:00Z',
  findings: [1, 2, 3, 4, 5, 6].map((n) => finding(n, ['hard', 'ask', 'good'][n % 3])), watch: [],
  actions: [{ reader: 'anyone', label: 'Set a limit', text: 'Set a low cap before first use.' }],
};
/** A finished run as the live site would send it, for a subject the records know nothing about. */
async function liveRuns(page: Page, target: string, topic: boolean) {
  await openExample(page);
  const record = await page.evaluate(() => JSON.parse(Object.entries(localStorage).find(([, v]) => v.includes('"evidence_mode":"demo"'))![1])[0]);
  const entity = { key: 'x', name: target, wikipedia_title: null, cik: null };
  Object.assign(record, { run_id: '11111111-1111-4111-8111-111111111111', evidence_mode: 'live', evidence: [], raw_signals: [], series: [], entity, mission: { ...record.mission, target, target_type: topic ? 'offering' : 'client' } });
  for (const s of record.sources) s.status = 'no_data';
  const at = { run_id: record.run_id, agent: null, progress: 0.1, ts: record.created_at };
  const lines = [
    { type: 'event', event: { ...at, seq: 0, kind: 'milestone', phase: 'resolved', detail: 'x', partial_result: { entity, topic } } },
    { type: 'event', event: { ...at, seq: 1, kind: 'agent_update', agent: 'SECTOR', phase: 'fetching', detail: 'x', partial_result: { state: 'finished', status: 'success', found: ['2,370 thousand people work in US IT services'] } } },
    { type: 'record', record },
  ];
  await page.route('**/api/health', (r) => r.continue());
  await page.route('**/api/runs/stream', (r) => r.fulfill({ contentType: 'application/x-ndjson', body: `${lines.map((l) => JSON.stringify(l)).join('\n')}\n` }));
  await page.route('**/api/news', (r) => r.fulfill({ json: { ok: true, answered: true, headlines: [] } }));
}

test('a question gets one web study of the whole question, kept with the brief', async ({ page }) => {
  const question = 'Safety and risk of personal AI agents for shopping';
  await liveRuns(page, question, true);
  let asked = 0;
  let go: () => void = () => undefined;
  await page.route('**/api/research', async (r) => { asked++; expect(r.request().postDataJSON()).toMatchObject({ name: question, topic: true }); await new Promise<void>((x) => { go = x; }); await r.fulfill({ json: { ok: true, available: true, research: STUDY } }); });
  await box(page).fill(question);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Now reading the web')).toBeVisible();
  await expect(page.locator('main')).not.toContainText('IT services');
  go();
  await expect(h1(page)).toHaveText(STUDY.headline);
  await expect(page.locator('.changes ol > li')).toHaveCount(3);
  await expect(page.locator('.further summary', { hasText: 'More from the web' })).toContainText('3');
  await expect(page.locator('.questions')).toContainText('Set a low cap');
  await expect(page.getByText('An AI read the pages')).toBeVisible();
  await expect(page.locator('.news')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.reload();
  await expect(h1(page)).toHaveText(STUDY.headline);
  expect(asked).toBe(1);
});

test('without the web study the records are shown, and it can be asked for again', async ({ page }) => {
  await liveRuns(page, 'Example Division', false);
  let asked = 0;
  await page.route('**/api/research', (r) => r.fulfill(asked++ === 0 ? { status: 500, json: { ok: false, error: 'x' } } : { json: { ok: true, available: true, research: STUDY } }));
  await box(page).fill('Example Division');
  await page.keyboard.press('Enter');
  await expect(page.getByText('The web research did not come through.')).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(h1(page)).toHaveText(STUDY.headline);
});

test('the one listed company that may be meant is one click away', async ({ page }) => {
  await openExample(page);
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      const text = localStorage.getItem(key)!;
      if (!text.includes('"evidence_mode":"demo"')) continue;
      const runs = JSON.parse(text);
      for (const r of runs) {
        Object.assign(r, { evidence_mode: 'live', evidence: [], raw_signals: [], series: [] });
        Object.assign(r.entity, { wikipedia_title: null, cik: null, maybe: 'Northwind Outdoor Goods' });
        for (const x of r.sources) x.status = 'no_data';
      }
      localStorage.setItem(key, JSON.stringify(runs));
    }
  });
  await page.route('**/api/news', (r) => r.fulfill({ json: { ok: true, answered: true, headlines: [] } }));
  await page.reload();
  await expect(h1(page)).toHaveText('Did you mean Northwind Outdoor Goods?');
  await expect(page.locator('main')).not.toContainText('It may be private');
  await page.getByRole('button', { name: 'Look up Northwind Outdoor Goods' }).click();
  await expect(page.locator('.brief .meta strong')).toHaveText('Northwind Outdoor Goods', { timeout: 20_000 });
});

/** A sample brief relabelled as live, so that the check runs as it would on the real site. The services are stood in. */
async function openLive(page: Page, problems: string[] | null) {
  await page.route('**/api/check', (r) => r.fulfill({ json: { ok: true, problems } }));
  await page.route('**/api/news', (r) => r.fulfill({ json: { ok: true, headlines: [], answered: true } }));
  await page.route('**/api/research', (r) => r.fulfill({ json: { ok: true, available: false, research: null } }));
  await page.route('https://api.gdeltproject.org/**', (r) => r.abort());
  await page.goto('/');
  await search(page, 'Meridian Bank');
  await page.evaluate(() => localStorage.setItem('signal-engine:runs:v1', localStorage.getItem('signal-engine:runs:v1')!.replaceAll('"evidence_mode":"demo"', '"evidence_mode":"live"')));
  await page.reload();
}

test('what the check finds wrong stands above the headline and goes with a copy', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openLive(page, ['Verify the year of these figures.']);
  const note = page.locator('.head .flagged');
  await expect(note).toContainText('Verify the year of these figures.');
  expect((await note.boundingBox())!.y).toBeLessThan((await h1(page).boundingBox())!.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Copy brief' }).click();
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('> - Verify the year of these figures.');
});

test('a page that was not checked says so', async ({ page }) => {
  await openLive(page, null);
  await expect(page.locator('.head')).toContainText('This page was not checked for mistakes.');
  await expect(page.locator('.head').getByRole('button', { name: 'Check it again' })).toBeVisible();
});
