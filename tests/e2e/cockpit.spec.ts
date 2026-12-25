import { expect, type Page, test } from '@playwright/test';

const h1 = (page: Page) => page.getByRole('heading', { level: 1 });
const ready = (page: Page, name: string) => expect(h1(page)).toContainText(name, { timeout: 20_000 }).then(() => expect(page.getByRole('heading', { name: 'What it means for you' })).toBeVisible({ timeout: 20_000 }));
async function openTemplate(page: Page, title = /Prepare a QBR/) {
  await page.goto('/');
  await page.getByRole('button', { name: title }).click();
  await expect(page.getByRole('heading', { name: 'What it means for you' })).toBeVisible({ timeout: 20_000 });
}
const openSetup = async (page: Page) => { const t = page.getByRole('button', { name: 'Change', exact: true }); if (await t.isVisible()) await t.click(); };

test('one click gives a management readout free of model jargon', async ({ page }) => {
  await openTemplate(page);
  await expect(h1(page)).toContainText('Northwind Retail');
  await expect(page.getByText('Sample data, not real evidence')).toBeVisible();
  for (const name of ['How sure we are', 'What is moving', 'Ask next', 'What would change this view', 'Why we think so']) await expect(page.getByRole('heading', { name })).toBeVisible();
  await expect(page.getByText('Vendors', { exact: true })).toBeVisible();
  const text = await page.locator('main').innerText();
  expect(text).not.toMatch(/z-score|sigma|ephemeral|supabase|mission_type|EWMA|CUSUM|undefined|NaN|\[object/i);
});

test('plain words set up the mission and run it', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('What are you walking into?').fill('Prepping a QBR with Meridian Bank next week, are they likely to expand?');
  await page.keyboard.press('Enter');
  await ready(page, 'Meridian Bank');
  await openSetup(page);
  await expect(page.getByLabel('Who or what to look at')).toHaveValue('Meridian Bank');
  await expect(page.getByLabel('What you are preparing')).toHaveValue('qbr');
});

test('a second run compares itself with the first and survives a reload', async ({ page }) => {
  await openTemplate(page);
  await expect(page.getByText('This is the first look')).toBeVisible();
  await page.getByRole('button', { name: 'Run again' }).click();
  await expect(page.getByText(/The overall picture (is unchanged|moved)/)).toBeVisible({ timeout: 20_000 });
  const headline = await h1(page).innerText();
  await page.reload();
  await expect(h1(page)).toHaveText(headline);
  await page.getByRole('button', { name: 'Signal Engine' }).click();
  await expect(page.getByRole('heading', { name: 'Your watchlist' })).toBeVisible();
  await expect(page.locator('.recent li')).toHaveCount(1);
});

test('a source can be removed and restored from the ask bar', async ({ page }) => {
  await openTemplate(page);
  await page.getByLabel('Challenge this view').fill('ignore the news');
  await page.keyboard.press('Enter');
  await expect(page.getByText('What if: without news coverage.')).toBeVisible();
  await expect(page.locator('.hoisted li.missing', { hasText: 'News' })).toBeVisible();
  await page.locator('.whatif').getByRole('button').click();
  await expect(page.locator('.whatif')).toHaveCount(0);
  await page.getByLabel('Challenge this view').fill('sing me a song');
  await page.keyboard.press('Enter');
  await expect(page.getByText(/I can leave out or isolate a source/)).toBeVisible();
});

test('two accounts can be compared', async ({ page }) => {
  await openTemplate(page);
  await page.getByLabel('Challenge this view').fill('compare with Halden Energy');
  await page.keyboard.press('Enter');
  await expect(h1(page)).toHaveText('Northwind Retail and Halden Energy, side by side', { timeout: 20_000 });
});

test('the working shows numbers and trace only when asked', async ({ page }) => {
  await openTemplate(page);
  await expect(page.getByText('Missing-data penalty')).toHaveCount(0);
  await page.getByText('Show the working').click();
  await expect(page.getByText('Missing-data penalty')).toBeVisible();
  await expect(page.getByText(/^Composite:/).last()).toBeVisible();
});

test('an empty target is explained, not failed', async ({ page }) => {
  await page.goto('/');
  await openSetup(page);
  await page.getByRole('button', { name: 'Build readout' }).click();
  await expect(page.getByText('Name an account, sector or theme to watch.')).toBeVisible();
  await expect(page.getByLabel('Who or what to look at')).toBeFocused();
});

test('a server failure offers a way back', async ({ page }) => {
  await page.route('**/api/runs/stream', (r) => r.fulfill({ status: 500, json: { ok: false, error: 'Something went wrong on our side. Please try again.' } }));
  await page.goto('/');
  await page.getByRole('button', { name: /Spot delivery risk/ }).click();
  await expect(h1(page)).toHaveText('That run did not finish');
  await page.unroute('**/api/runs/stream');
  await page.getByRole('button', { name: 'Try again' }).click();
  await ready(page, 'Halden Energy');
});

test('nothing scrolls sideways', async ({ page }) => {
  await page.goto('/');
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(await overflow()).toBeLessThanOrEqual(0);
  await openTemplate(page);
  expect(await overflow()).toBeLessThanOrEqual(0);
});

const askFor = async (page: Page, text: string) => { await page.getByLabel('Challenge this view').fill(text); await page.keyboard.press('Enter'); };

test('replies to a question appear where the reader is looking', async ({ page }) => {
  await openTemplate(page);
  await page.getByRole('heading', { name: 'Why we think so' }).scrollIntoViewIfNeeded();
  await askFor(page, 'sing me a song');
  await expect(page.locator('.ask .notice')).toBeInViewport();
  await askFor(page, 'show 90 days');
  await expect(page.locator('.ask .notice')).toHaveText(/already looks 90 days ahead/);
});

test('a new result starts at the top with focus on its heading', async ({ page }) => {
  await openTemplate(page);
  await page.getByRole('button', { name: 'Why?' }).click();
  await page.getByRole('button', { name: 'Run again' }).click();
  await expect(page.getByText(/The overall picture (is unchanged|moved)/)).toBeVisible({ timeout: 20_000 });
  await expect(h1(page)).toBeInViewport();
  await expect(h1(page)).toBeFocused();
});

test('back, forward and stop never lose a readout', async ({ page }) => {
  await openTemplate(page);
  await askFor(page, 'look 180 days ahead');
  await expect(h1(page)).toHaveText('Northwind Retail: 90 days and 180 days, side by side', { timeout: 20_000 });
  await page.reload();
  await expect(h1(page)).toHaveText('Northwind Retail: 90 days and 180 days, side by side');
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'What it means for you' })).toBeVisible();
  await page.goBack();
  await expect(h1(page)).toHaveText('Know what is changing before you walk in');
  await page.goForward();
  await expect(page.getByRole('heading', { name: 'What it means for you' })).toBeVisible();
  await page.route('**/api/runs/stream', () => undefined);
  await page.getByRole('button', { name: 'Run again' }).click();
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.getByRole('heading', { name: 'What it means for you' })).toBeVisible();
});

test('damaged saved data does not lock anyone out', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => { localStorage.setItem('signal-engine:runs:v1', '[{"run_id":"x","readout":{},"model":{}}]'); localStorage.setItem('signal-engine:memory:v1', '"oops"'); });
  await openTemplate(page);
});

test('the page opens on the composer', async ({ page }) => {
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await openSetup(page);
  await expect(page.getByLabel('What are you walking into?')).toBeInViewport();
});
