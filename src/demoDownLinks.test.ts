// The WAN simulator takes links down (testing/exporter/sim/wan.js): one for
// good (hardDown) and one while its site is down (incident, the link to the
// flapping SITE-DFW). A down link has status 0 and frozen counters, so its
// rate is 0. A demo that draws one without a Status Query shows a healthy
// link at 0.0 b/s (#722). Every demo that draws one binds its status series,
// and the series is there to bind: a Prometheus panel queries wm_link_status
// with the LINK legend, and the bridge writes it under the same name to every
// other data source.
//
// A real map gives every link a Status Query and only the ones that are down
// read DOWN, so the maps of the shared WAN topology bind every link they
// draw: a link the simulator takes down next reads DOWN with no change here.
import fs from 'fs';
import path from 'path';

const testing = path.join(__dirname, '..', 'testing');
const dir = path.join(testing, 'grafana', 'dashboards');

// The simulator's links, by their `link` label, with the two flags that take
// one down.
const sim = fs.readFileSync(path.join(testing, 'exporter', 'sim', 'wan.js'), 'utf8');
const simLinks = /const simLinks = \[\n([\s\S]*?)\n\];/.exec(sim)?.[1] ?? '';
const SIM_LINKS = (simLinks.match(/\{[^{}]*\}/g) ?? []).map((entry) => ({
  link: /\blink: '([^']+)'/.exec(entry)?.[1] ?? '(no link label)',
  hardDown: /\bhardDown: true\b/.test(entry),
  incident: /\bincident: true\b/.test(entry),
}));
const HARD_DOWN = SIM_LINKS.filter((l) => l.hardDown).map((l) => l.link);
const CAN_GO_DOWN = SIM_LINKS.filter((l) => l.hardDown || l.incident).map((l) => l.link);

// The simulator link a drawn link is, or a part of: `link-<name>`, or
// `link-<name>/a` and `/z`, the two halves of one routed through a VIA. The
// longest name wins, as `core-a<->core-b/1` is a link of its own.
const simLinkOf = (id: string): string | undefined =>
  SIM_LINKS.map((l) => l.link)
    .filter((name) => id === `link-${name}` || id.startsWith(`link-${name}/`))
    .sort((a, b) => b.length - a.length)[0];

// Every weathermap panel of the demo dashboards: [file, panel].
const panels: Array<[string, any]> = fs
  .readdirSync(dir)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .flatMap((file) =>
    (JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')).panels ?? [])
      .filter((panel: any) => Array.isArray(panel.options?.weathermap?.links))
      .map((panel: any) => [file, panel] as [string, any])
  );

// The parts of simulator link `name` that a panel draws.
const partsOf = (panel: any, name: string): any[] =>
  panel.options.weathermap.links.filter((l: any) => simLinkOf(String(l.id)) === name);

const drawing = (names: string[]): Array<[string, string, any]> =>
  panels.flatMap(([file, panel]) =>
    names.filter((name) => partsOf(panel, name).length > 0).map((name) => [file, name, panel] as [string, string, any])
  );

// Every panel that draws a link the simulator takes down: [file, link, panel].
const drawn = drawing(CAN_GO_DOWN);

// The maps of the shared WAN topology (generate-scenario-dashboards.js and
// the demos cloned from its utilization map), by its first link, with every
// simulator link each draws.
const WAN = panels.filter(([, panel]) => partsOf(panel, 'core-a<->core-b/1').length > 0);
const wanLinks = WAN.flatMap(([file, panel]) =>
  SIM_LINKS.map((l) => l.link)
    .filter((name) => partsOf(panel, name).length > 0)
    .map((name) => [file, name, panel] as [string, string, any])
);

const readsItsStatus = (name: string, panel: any) => {
  const parts = partsOf(panel, name);
  expect(parts.length).toBeGreaterThan(0);
  // Both halves of a link through a VIA: the half without it would stay green.
  parts.forEach((link) => expect([link.id, link.statusQuery]).toEqual([link.id, `LINK ${name}`]));
  if (panel.datasource?.type === 'prometheus') {
    // Prometheus, VictoriaMetrics and Mimir: the panel's own query names the series.
    expect(panel.targets.map((t: any) => [t.expr, t.legendFormat])).toContainEqual(['wm_link_status', 'LINK {{link}}']);
  }
};

test('the simulator has a link that is down for good, and demos draw it', () => {
  expect(HARD_DOWN).toContain('core-a<->core-b/2');
  expect(drawn.map(([file]) => file)).toEqual(
    expect.arrayContaining(['wm-wan-utilization.json', 'wm-incident-replay.json', 'wm-wan-influx.json'])
  );
});

test('the simulator takes the link to the flapping site down with it, and demos draw it', () => {
  expect(CAN_GO_DOWN).toEqual(['core-a<->core-b/2', 'edge-1<->site-dfw']);
  // The one rule that sets wm_link_status to 0: with another, the flags read
  // above are no longer every link that goes down.
  expect(sim.match(/linkUp = 0;/g)).toHaveLength(1);
  expect(sim).toContain('if (l.hardDown || (l.incident && deviceDown)) {\n        linkUp = 0;');
  const files = drawn.filter(([, name]) => name === 'edge-1<->site-dfw').map(([file]) => file);
  expect(files).toEqual(
    expect.arrayContaining([
      'wm-wan-utilization.json',
      'wm-device-health.json',
      'wm-capacity-planning.json',
      'wm-incident-replay.json',
      'wm-animated-traffic.json',
      'wm-drag-arrange.json',
      'wm-polyline-links.json',
      'wm-port-label-offset.json',
      'wm-wan-influx.json',
      'wm-wan-zabbix.json',
    ])
  );
});

test.each(drawn)('%s: %s reads its status', (_file, name, panel) => {
  readsItsStatus(name, panel);
});

test('the shared WAN topology is drawn by the WAN demos and their data-source copies', () => {
  // Four scenario dashboards, the four demos cloned from the utilization map
  // and its twelve per-data-source copies.
  const files = WAN.map(([file]) => file);
  expect(files.length).toBeGreaterThanOrEqual(20);
  expect(files).toEqual(expect.arrayContaining(['wm-wan-utilization.json', 'wm-wan-influxdb3.json']));
  // Eight links, the one to SITE-NYC in two halves on the maps that route it
  // through a VIA.
  expect(new Set(wanLinks.filter(([file]) => file === 'wm-wan-utilization.json').map(([, name]) => name)).size).toBe(8);
});

test.each(wanLinks)('%s: %s reads its status, as every link of the WAN does', (_file, name, panel) => {
  readsItsStatus(name, panel);
});

test('the bridge writes the link status under the name the demos bind', () => {
  const bridge = fs.readFileSync(path.join(testing, 'bridge', 'bridge.py'), 'utf8');
  const table = /^SERIES = \{\n([\s\S]*?)^\}/m.exec(bridge)?.[1] ?? '';
  expect(table).toContain(`"wm_link_status": lambda l: f"LINK {l.get('link','')}",`);
});
