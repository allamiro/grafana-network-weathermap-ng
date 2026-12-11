import { chromium, FullConfig } from '@playwright/test';
import { PROBES, dashboardUrl, isComplete, isPermanent, readMap } from './datasources.shared';

// Readiness, once per data source before any dashboard is checked: poll each
// data source's WAN demo until it shows every value. The backends start at
// different speeds (Zabbix and Elasticsearch are slow) and the bridge only
// writes to a backend once it answers, so this is the one long wait; the
// dashboard checks after it poll only briefly. A data source that isn't ready
// by the deadline is recorded, not fatal here: its dashboards then get one
// look each instead of a wait, and the other data sources still get checked.
const READY_TIMEOUT_MS = 7 * 60_000;
const POLL_INTERVAL_MS = 10_000;

export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0].use.baseURL ?? 'http://localhost:3101';
  const browser = await chromium.launch({ channel: config.projects[0].use.channel });
  const deadline = Date.now() + READY_TIMEOUT_MS;
  const readiness: Record<string, { ready: boolean; seconds: number; reason: string }> = {};
  const started = Date.now();

  await Promise.all(
    Object.entries(PROBES).map(async ([source, uid]) => {
      const page = await browser.newPage({ viewport: { width: 1600, height: 1200 } });
      let reason = 'no map drawn';
      for (;;) {
        try {
          await page.goto(baseURL + dashboardUrl(uid), { waitUntil: 'networkidle' });
          await page.getByTestId('link').first().waitFor({ timeout: 30_000 });
          const state = await readMap(page);
          if (isComplete(uid, state)) {
            readiness[source] = { ready: true, seconds: Math.round((Date.now() - started) / 1000), reason: '' };
            break;
          }
          reason =
            state.notice ||
            (state.naLinks.length > 0 ? `n/a on ${state.naLinks.join(', ')}` : 'every value label reads 0');
          if (isPermanent(state.notice)) {
            break;
          }
        } catch (e) {
          reason = `page did not load: ${(e as Error).message.split('\n')[0]}`;
        }
        if (Date.now() > deadline) {
          break;
        }
        await page.waitForTimeout(POLL_INTERVAL_MS);
      }
      readiness[source] ??= { ready: false, seconds: Math.round((Date.now() - started) / 1000), reason };
      await page.close();
    })
  );
  await browser.close();

  for (const [source, r] of Object.entries(readiness)) {
    console.log(`${source}: ${r.ready ? `ready after ${r.seconds}s` : `NOT READY after ${r.seconds}s (${r.reason})`}`);
  }
  // Workers inherit the environment of the main process.
  process.env.WM_DATASOURCE_READINESS = JSON.stringify(readiness);
}
