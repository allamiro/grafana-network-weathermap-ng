import { dirname } from 'path';
import { defineConfig, devices } from '@playwright/test';

const pluginE2eAuth = `${dirname(require.resolve('@grafana/plugin-e2e'))}/auth`;

// PW_CHANNEL=chrome reuses the system Chrome install instead of downloading
// Playwright's bundled Chromium (handy locally / offline). Chromium projects
// only: Firefox and WebKit have no such channel.
const channel = process.env.PW_CHANNEL || undefined;

// Every browser project logs in through the same auth setup and reads its
// saved session.
const storageState = 'playwright/.auth/admin.json';

export default defineConfig({
  testDir: './tests',
  // Provisions the fixtures several tests share, once per run (#551). Runs
  // even with --no-deps (npm run e2e:local), unlike a setup project.
  globalSetup: './tests/global-setup.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  // The html reporter blocks at the end of a local run serving the report;
  // keep it for CI artifacts but list output locally.
  reporter: process.env.CI ? 'html' : [['line'], ['html', { open: 'never' }]],
  use: {
    // Target any Grafana instance via GRAFANA_URL=http://host:port.
    // Defaults to the testing/ docker-compose stack (Grafana on :3101 with
    // the plugin, Prometheus, and demo dashboards provisioned); CI passes
    // its own URL explicitly.
    baseURL: process.env.GRAFANA_URL || 'http://localhost:3101',
    trace: 'on-first-retry',
  },
  // One project per browser engine (#558): Chromium, Firefox (Gecko) and
  // WebKit (Safari's engine). CI runs each in its own job with
  // --project=<name>; a plain `npx playwright test` runs all three.
  projects: [
    {
      // Runs in Chromium whichever browser is tested (plugin-e2e's API client
      // opens a Chromium context), so a Firefox or WebKit job installs
      // Chromium's headless shell too.
      name: 'auth',
      testDir: pluginE2eAuth,
      testMatch: [/.*\.js/],
      use: { channel },
    },
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], channel, storageState },
      dependencies: ['auth'],
    },
    // Firefox runs Grafana's editor about 1.4x slower than Chromium: the
    // save-and-reload test took 28 s of the default 30 s there (17 s in
    // Chromium). Both non-Chromium engines get a 60 s ceiling, which costs
    // nothing while tests pass.
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'], storageState },
      dependencies: ['auth'],
      timeout: 60_000,
    },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'], storageState },
      dependencies: ['auth'],
      timeout: 60_000,
    },
  ],
});
