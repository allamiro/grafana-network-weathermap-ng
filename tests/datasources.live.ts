import { test, expect, Page } from '@playwright/test';
import {
  ALLOWED_NA,
  DASHBOARDS,
  dashboardUrl,
  dataSourceOf,
  isComplete,
  isPermanent,
  readMap,
  unexpectedNa,
  MapState,
} from './datasources.shared';

// Every data source's demo dashboards, against the full testing/ stack with
// real data flowing from the exporter through Prometheus and the bridge
// (testing/bridge/bridge.py). The weathermap binds series by display name, and
// each data source names its series its own way, so a regression can break one
// data source while the others still work. For each dashboard: the map
// renders, at least one value label is non-zero, no link reads n/a beyond the
// allow-list, and no panel query fails. The long wait for each backend is in
// datasources.setup.ts; here each dashboard gets a short poll. Config:
// tests/datasources.config.ts. Workflow: .github/workflows/datasources.yml.

// How long a dashboard may take once its data source is ready: copies of the
// optical demos can trail the WAN probe by a few bridge cycles.
const DASHBOARD_TIMEOUT_MS = 90_000;
const POLL_INTERVAL_MS = 10_000;

interface QueryProblem {
  status: number;
  message: string;
}

// Errors from Grafana's query endpoint: an HTTP error, or a per-query error in
// an otherwise successful response (a bad query, a backend that failed).
// `settled()` waits for the responses seen so far to be read.
function watchQueries(page: Page) {
  const problems: QueryProblem[] = [];
  const pending: Array<Promise<void>> = [];
  page.on('response', (response) => {
    if (!response.url().includes('/api/ds/query')) {
      return;
    }
    pending.push(
      (async () => {
        let body: { message?: string; results?: Record<string, { error?: string; status?: number }> } = {};
        try {
          body = await response.json();
        } catch {
          // A body that isn't JSON still counts when the status is an error.
        }
        if (response.status() >= 400) {
          problems.push({ status: response.status(), message: body.message ?? response.statusText() });
        }
        for (const [refId, result] of Object.entries(body.results ?? {})) {
          if (result.error || (result.status ?? 200) >= 400) {
            problems.push({ status: result.status ?? 0, message: `${refId}: ${result.error ?? 'error'}` });
          }
        }
      })()
    );
  });
  return {
    problems,
    reset: () => {
      problems.length = 0;
      pending.length = 0;
    },
    settled: () => Promise.all(pending),
  };
}

const readiness: Record<string, { ready: boolean; reason: string }> = JSON.parse(
  process.env.WM_DATASOURCE_READINESS ?? '{}'
);

test.describe('data-source demo dashboards', () => {
  for (const uid of DASHBOARDS) {
    test(`${uid} renders live values`, async ({ page }) => {
      // A data source that never became ready gets one look instead of a
      // wait, so a broken backend fails its dashboards quickly, each with
      // what it actually shows.
      const source = dataSourceOf(uid);
      const ready = readiness[source]?.ready === true;
      const context = ready ? '' : ` [data source ${source} not ready: ${readiness[source]?.reason ?? 'not probed'}]`;

      const queries = watchQueries(page);
      const deadline = Date.now() + (ready ? DASHBOARD_TIMEOUT_MS : 0);
      let state: MapState = { labels: [], naLinks: [], nonZero: 0, notice: '' };
      for (;;) {
        queries.reset();
        await page.goto(dashboardUrl(uid), { waitUntil: 'networkidle' });
        await expect(page.getByTestId('link').first()).toBeVisible({ timeout: 30_000 });
        state = await readMap(page);
        expect(isPermanent(state.notice), `panel notice: ${state.notice}${context}`).toBe(false);
        if (isComplete(uid, state) || Date.now() > deadline) {
          break;
        }
        await page.waitForTimeout(POLL_INTERVAL_MS);
      }

      expect(state.labels.length, `value labels${context}`).toBeGreaterThan(0);
      expect(state.nonZero, `non-zero value labels (of ${state.labels.join(' | ')})${context}`).toBeGreaterThan(0);
      const allowed = Object.keys(ALLOWED_NA[uid] ?? {});
      expect(
        unexpectedNa(uid, state),
        `links reading n/a (allowed: ${allowed.join(', ') || 'none'})${context}`
      ).toEqual([]);
      await queries.settled();
      expect(queries.problems, `panel query errors${context}`).toEqual([]);
      expect(state.notice, `panel notice${context}`).toBe('');
    });
  }
});
