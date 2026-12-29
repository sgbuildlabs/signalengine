/**
 * Asks a deployment about many companies and saves each brief's record. Web research is blocked in the browser, so it costs nothing.
 *   node scripts/wide-collect.cjs <address, with a share link if it is protected> <folder> [companies.txt]
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const [address, folder, names = path.join(__dirname, 'wide-companies.txt')] = process.argv.slice(2);
if (!address || !folder) { console.error('usage: wide-collect.cjs <address> <folder> [companies.txt]'); process.exit(1); }
const list = fs.readFileSync(names, 'utf8').split('\n').map((s) => s.trim()).filter(Boolean);
fs.mkdirSync(folder, { recursive: true });

(async () => {
  const proxy = process.env.HTTPS_PROXY;
  const browser = await chromium.launch(proxy ? { proxy: { server: proxy } } : {});
  const first = await browser.newContext();
  const door = await first.newPage();
  await door.goto(address);
  await door.waitForSelector('#ask');
  const storageState = await first.storageState();
  const home = new URL('/', address).href;
  let next = 0;
  const work = async () => {
    while (next < list.length) {
      const name = list[next++];
      const file = path.join(folder, `${name.replace(/\W+/g, '-')}.json`);
      if (fs.existsSync(file)) continue;
      const context = await browser.newContext({ storageState });
      const page = await context.newPage();
      try {
        await page.route('**/api/research**', (r) => r.abort());
        await page.goto(home);
        await page.fill('#ask', name);
        await page.keyboard.press('Enter');
        await page.waitForSelector('.brief h1', { timeout: 60_000 });
        await page.waitForTimeout(700);
        fs.writeFileSync(file, await page.evaluate(() => localStorage.getItem('signal-engine:runs:v1')));
      } catch (e) { console.log(name, String(e).slice(0, 160)); }
      await context.close();
    }
  };
  // More at once and the sources start to refuse.
  await Promise.all(Array.from({ length: 5 }, work));
  await browser.close();
  console.log(`${fs.readdirSync(folder).length} of ${list.length} saved`);
})();
