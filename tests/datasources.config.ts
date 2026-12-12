import { defineConfig, devices } from '@playwright/test';

// Live data-source check (tests/datasources.live.ts): every data source's demo
// dashboards against the full testing/ stack, with real data flowing through
// the bridge. Its own config so the regular E2E suite (playwright.config.ts,
// *.spec.ts) never picks it up: that suite runs against a bare Grafana with no
// data sources. Run by .github/workflows/datasources.yml; locally:
//   npm run build && (cd testing && docker compose --profile extra up -d --build)
//   npx playwright test -c tests/datasources.config.ts
export default defineConfig({
  testDir: '.',
  testMatch: 'datasources.live.ts',
  // Waits up to 7 minutes for each data source to have data (all at once),
  // before any dashboard is checked.
  globalSetup: './datasources.setup.ts',
  // The time budget nests inside the workflow's: setup (~2.5 min) + this
  // run (at most 14 min) stays under the step's 16 and the job's 20 minutes,
  // so a failing run always ends here, with its report written and the
  // workflow's log and upload steps still to run.
  globalTimeout: 14 * 60_000,
  // One dashboard: a 90 s poll once its data source is ready, plus page loads.
  timeout: 3 * 60_000,
  // Two dashboards at a time; the runner also hosts the eleven backends.
  fullyParallel: true,
  workers: 2,
  forbidOnly: !!process.env.CI,
  retries: 0,
  // The html report is uploaded as an artifact when the workflow fails.
  reporter: [['line'], ['html', { open: 'never' }]],
  use: {
    // The testing/ stack's Grafana (anonymous Admin), as for the E2E suite.
    ...devices['Desktop Chrome'],
    baseURL: process.env.GRAFANA_URL || 'http://localhost:3101',
    channel: process.env.PW_CHANNEL || undefined,
    viewport: { width: 1600, height: 1200 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
});
