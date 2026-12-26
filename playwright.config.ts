import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

const local = '/opt/pw-browsers/chromium';
const executablePath = existsSync(local) ? local : undefined;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 45_000,
  retries: process.env.CI ? 1 : 0,
  use: { baseURL: 'http://localhost:3210', launchOptions: { executablePath } },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: 'npm run build && npx next start -p 3210',
    url: 'http://localhost:3210/api/health',
    timeout: 180_000,
    reuseExistingServer: !process.env.CI,
    env: { SIGNAL_DEMO_DELAY: '0', DEFAULT_EVIDENCE: 'demo' },
  },
});
