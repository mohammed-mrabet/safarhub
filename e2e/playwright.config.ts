import { defineConfig, devices } from '@playwright/test';

/**
 * Browser tests on a running stack (docker compose, or the dev servers).
 *   SITE_URL       default http://localhost:3001
 *   EXTRANET_URL   default http://localhost:8080
 *   DEMO_PASSWORD  password of the demo accounts (SEED_DEMO_PASSWORD)
 */
export default defineConfig({
  testDir: './browser',
  timeout: 45_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }], ['junit', { outputFile: 'playwright-junit.xml' }]],
  use: {
    ...devices['Desktop Chrome'],
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
});
