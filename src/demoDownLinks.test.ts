// The WAN simulator keeps some links down for good (hardDown in
// testing/exporter/sim/wan.js): status 0 and counters frozen, so their rate
// is 0. A demo that draws one without a Status Query shows a healthy link at
// 0.0 b/s (#722). Every demo that draws one binds its status series, and the
// series is there to bind: a Prometheus panel queries wm_link_status with the
// LINK legend, and the bridge writes it under the same name to every other
// data source.
import fs from 'fs';
import path from 'path';

const testing = path.join(__dirname, '..', 'testing');
const dir = path.join(testing, 'grafana', 'dashboards');

// The links of simLinks marked hardDown, by their `link` label.
const sim = fs.readFileSync(path.join(testing, 'exporter', 'sim', 'wan.js'), 'utf8');
const simLinks = /const simLinks = \[\n([\s\S]*?)\n\];/.exec(sim)?.[1] ?? '';
const HARD_DOWN = (simLinks.match(/\{[^{}]*\}/g) ?? [])
  .filter((entry) => /\bhardDown: true\b/.test(entry))
  .map((entry) => /\blink: '([^']+)'/.exec(entry)?.[1] ?? '(no link label)');

// Every weathermap panel that draws one of them: [file, link, panel].
const drawn: Array<[string, string, any]> = fs
  .readdirSync(dir)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .flatMap((file) =>
    (JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')).panels ?? []).flatMap((panel: any) =>
      HARD_DOWN.filter((name) =>
        (panel.options?.weathermap?.links ?? []).some((l: any) => l.id === `link-${name}`)
      ).map((name) => [file, name, panel] as [string, string, any])
    )
  );

test('the simulator has a link that is down for good, and demos draw it', () => {
  expect(HARD_DOWN).toContain('core-a<->core-b/2');
  expect(drawn.map(([file]) => file)).toEqual(
    expect.arrayContaining(['wm-wan-utilization.json', 'wm-incident-replay.json', 'wm-wan-influx.json'])
  );
});

test.each(drawn)('%s: %s reads its status', (_file, name, panel) => {
  const link = panel.options.weathermap.links.find((l: any) => l.id === `link-${name}`);
  expect(link.statusQuery).toBe(`LINK ${name}`);
  if (panel.datasource?.type === 'prometheus') {
    // Prometheus, VictoriaMetrics and Mimir: the panel's own query names the series.
    expect(panel.targets.map((t: any) => [t.expr, t.legendFormat])).toContainEqual(['wm_link_status', 'LINK {{link}}']);
  }
});

test('the bridge writes the link status under the name the demos bind', () => {
  const bridge = fs.readFileSync(path.join(testing, 'bridge', 'bridge.py'), 'utf8');
  const table = /^SERIES = \{\n([\s\S]*?)^\}/m.exec(bridge)?.[1] ?? '';
  expect(table).toContain(`"wm_link_status": lambda l: f"LINK {l.get('link','')}",`);
});
