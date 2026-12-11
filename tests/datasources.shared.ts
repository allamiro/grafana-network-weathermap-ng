import { Page } from '@playwright/test';

// Shared by the readiness probe (datasources.setup.ts) and the dashboard
// checks (datasources.live.ts).

// The per-data-source copies (testing/scripts/generate-datasource-dashboards.py
// and generate-optical-datasource-dashboards.py) are named <dashboard>-<suffix>.
export const SUFFIXES = ['influx', 'elastic', 'zabbix', 'postgres', 'mysql', 'graphite'];
const OPTICAL = ['wm-fttx-pon', 'wm-optical-levels', 'wm-dwdm-ring'];
const SCENARIOS = ['wm-sdwan-overlay'];

export const DASHBOARDS = [
  'wm-wan-utilization',
  ...SUFFIXES.map((s) => `wm-wan-${s}`),
  ...OPTICAL.flatMap((d) => [d, ...SUFFIXES.map((s) => `${d}-${s}`)]),
  'wm-sfp-dom',
  // Network scenarios (#557): the animated dashboard on every data source,
  // the static one (animation off) on Prometheus.
  ...SCENARIOS.flatMap((d) => [d, `${d}-static`, ...SUFFIXES.map((s) => `${d}-${s}`)]),
];

// The data source a dashboard reads: its suffix, or Prometheus.
export const dataSourceOf = (uid: string): string => SUFFIXES.find((s) => uid.endsWith(`-${s}`)) ?? 'prometheus';

// One dashboard per data source shows whether that backend has data at all:
// the WAN demo, whose series the bridge writes first.
export const PROBES: Record<string, string> = {
  prometheus: 'wm-wan-utilization',
  ...Object.fromEntries(SUFFIXES.map((s) => [s, `wm-wan-${s}`])),
};

// Links whose value labels read n/a on purpose, by dashboard, with the reason.
// Names are the links' accessible names: "<A node> to <Z node>".
export const ALLOWED_NA: Record<string, Record<string, string>> = {
  // The MLAG peer link is a copper DAC with no DOM: no series for either side
  // (use case 17).
  'wm-sfp-dom': { 'LEAF-1 to LEAF-2': 'DAC peer link without DOM' },
};

export interface MapState {
  // Every value label's text.
  labels: string[];
  // Links with an n/a value label, by accessible name.
  naLinks: string[];
  // Value labels with a non-zero number: an existing but empty or all-null
  // series reads "0 b/s", which is not n/a either.
  nonZero: number;
  // The panel's data notice (query error or missing data), if any.
  notice: string;
}

const isNa = (text: string) => /\bn\/a%?(?=[;,]|$)/.test(text.trim());

// Reads the rendered map. Link names come from the keyboard/screen-reader
// layer, whose accessible name for each link is "<A> to <Z>, <A value>; <Z> to
// <A>, <Z value>".
export async function readMap(page: Page): Promise<MapState> {
  const labels = (await page.getByTestId('link-value-label').allTextContents()).map((t) => t.trim());
  const names = await page
    .locator('[data-a11y-target^="link:"]')
    .evaluateAll((els) => els.map((el) => el.getAttribute('aria-label') ?? ''));
  const naLinks = names.filter(isNa).map((n) => n.split(',')[0].trim());
  const nonZero = labels.filter((t) => {
    const n = Number.parseFloat(t);
    return Number.isFinite(n) && n !== 0;
  }).length;
  const banner = page.getByTestId('weathermap-data-notice');
  const notice = (await banner.count()) > 0 ? await banner.innerText() : '';
  return { labels, naLinks, nonZero, notice };
}

// A data source that doesn't exist won't turn up by waiting.
export const isPermanent = (notice: string) => /not found/i.test(notice);

// The map has every value it should: labels drawn, at least one non-zero, and
// no n/a outside the allow-list.
export const unexpectedNa = (uid: string, state: MapState) =>
  state.naLinks.filter((name) => !(name in (ALLOWED_NA[uid] ?? {})));

export const isComplete = (uid: string, state: MapState) =>
  state.labels.length > 0 && state.nonZero > 0 && unexpectedNa(uid, state).length === 0 && state.notice === '';

export const dashboardUrl = (uid: string) => `/d/${uid}?orgId=1&kiosk&from=now-15m&to=now`;
