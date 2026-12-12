import { Page } from '@playwright/test';

// Shared by the readiness probe (datasources.setup.ts) and the dashboard
// checks (datasources.live.ts).

// The per-data-source copies (testing/scripts/generate-datasource-dashboards.py
// and generate-optical-datasource-dashboards.py) are named <dashboard>-<suffix>.
// CORE: every demo dashboard has a copy for each of these data sources. A new
// scenario dashboard's copies use this list, not SUFFIXES.
export const CORE = ['influx', 'elastic', 'zabbix', 'postgres', 'mysql', 'graphite'];
// EXTRA: the data sources added in #556 (in the stack's "extra" Compose
// profile, and Infinity) have copies of the WAN and optical levels demos only.
const EXTRA = ['infinity', 'infinity-csv', 'loki', 'victoriametrics', 'mimir', 'influxdb3'];
// Every data source with a demo copy: the WAN copies and the readiness probes.
export const SUFFIXES = [...CORE, ...EXTRA];
const OPTICAL = ['wm-fttx-pon', 'wm-optical-levels', 'wm-dwdm-ring', 'wm-sfp-dom', 'wm-wireless-backhaul'];
const SCENARIOS = ['wm-leaf-spine', 'wm-sdwan-overlay', 'wm-mpls-core', 'wm-ix-peering', 'wm-cloud-hybrid'];
const copiesOf = (d: string) => (d === 'wm-optical-levels' ? SUFFIXES : CORE).map((s) => `${d}-${s}`);

export const DASHBOARDS = [
  'wm-wan-utilization',
  ...SUFFIXES.map((s) => `wm-wan-${s}`),
  ...OPTICAL.flatMap((d) => [d, ...copiesOf(d)]),
  // Network scenarios (#557): the animated dashboard on Prometheus and the
  // core data sources, the static one (animation off) on Prometheus.
  ...SCENARIOS.flatMap((d) => [d, `${d}-static`, ...CORE.map((s) => `${d}-${s}`)]),
];

// The data source a dashboard reads: its suffix, or Prometheus.
export const dataSourceOf = (uid: string): string => SUFFIXES.find((s) => uid.endsWith(`-${s}`)) ?? 'prometheus';

// One dashboard per data source shows whether that backend has data at all:
// the WAN demo, whose series the bridge writes first.
export const PROBES: Record<string, string> = {
  prometheus: 'wm-wan-utilization',
  ...Object.fromEntries(SUFFIXES.map((s) => [s, `wm-wan-${s}`])),
};

// Links whose value labels read n/a on purpose, by dashboard, with the reason;
// a dashboard's per-data-source copies share its list. Names are the links'
// accessible names: "<A node> to <Z node>".
const NA_BY_DASHBOARD: Record<string, Record<string, string>> = {
  // The MLAG peer link is a copper DAC with no DOM: no series for either side
  // (use case 17).
  'wm-sfp-dom': { 'LEAF-1 to LEAF-2': 'DAC peer link without DOM' },
  // None on the wireless backhaul demo (use case 18): a hop that loses frame
  // sync in the rain fade still reports its RSL, and reads DOWN, not n/a.
};

// The source dashboard a copy was made from: its uid without the data
// source's suffix.
const sourceOf = (uid: string): string => {
  const suffix = SUFFIXES.find((s) => uid.endsWith(`-${s}`));
  return suffix ? uid.slice(0, -(suffix.length + 1)) : uid;
};

export const ALLOWED_NA: Record<string, Record<string, string>> = Object.fromEntries(
  DASHBOARDS.filter((uid) => sourceOf(uid) in NA_BY_DASHBOARD).map((uid) => [uid, NA_BY_DASHBOARD[sourceOf(uid)]])
);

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
