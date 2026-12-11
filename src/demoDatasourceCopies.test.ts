// The optical demos' per-data-source copies (#468) are generated from the
// Prometheus dashboards by testing/scripts/generate-optical-datasource-dashboards.py.
// They must draw the same map: the weathermap options are copied verbatim,
// except that a tooltip metric fed by an instant max_over_time/min_over_time
// query in the original gets that mode as its own Value Display Mode, and a
// node status reads its last non-null sample (Last), because Elasticsearch
// and Graphite end a range in an empty interval.
import fs from 'fs';
import path from 'path';

const dir = path.join(__dirname, '..', 'testing', 'grafana', 'dashboards');
const read = (file: string) => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));

// Each Prometheus demo and the scenario the bridge tags its series with.
const SCENARIOS: Record<string, string> = { 'wm-fttx-pon': 'pon', 'wm-optical-levels': 'pon', 'wm-dwdm-ring': 'dwdm' };
const SOURCES = Object.keys(SCENARIOS);
// suffix, data source uid, the name the copy's title starts with, the data
// source's type (referenced by uid and type, #578)
const COPIES: Array<[string, string, string, string]> = [
  ['influx', 'influxdb-wm', 'InfluxDB', 'influxdb'],
  ['elastic', 'elastic-wm-optical', 'Elasticsearch', 'elasticsearch'],
  ['zabbix', 'zabbix-wm', 'Zabbix', 'alexanderzobnin-zabbix-datasource'],
  ['postgres', 'postgres-wm', 'PostgreSQL', 'grafana-postgresql-datasource'],
  ['mysql', 'mysql-wm', 'MySQL', 'mysql'],
  ['graphite', 'graphite-wm', 'Graphite', 'graphite'],
];

// The scenario a copy's query selects, read from each data source's query.
const selectedScenarios = (suffix: string, targets: any[]): string[] =>
  targets.map((t) => {
    const text = (() => {
      switch (suffix) {
        case 'influx':
          return /r\.scenario == "([^"]+)"/.exec(t.query ?? '')?.[1];
        case 'elastic':
          return /^scenario:(\S+)$/.exec(t.query ?? '')?.[1];
        case 'zabbix':
          return /^wm-(\S+)$/.exec(t.host?.filter ?? '')?.[1];
        case 'postgres':
        case 'mysql':
          return /scenario = '([^']+)'/.exec(t.rawSql ?? '')?.[1];
        case 'graphite':
          return /'scenario=([^']+)'/.exec(t.target ?? '')?.[1];
        default:
          return undefined;
      }
    })();
    return text ?? `(no scenario in the ${suffix} query)`;
  });

const overTimeModes = (panel: any): Record<string, string> => {
  const modes: Record<string, string> = {};
  for (const t of panel.targets ?? []) {
    const m = /^\s*(max|min)_over_time\(/.exec(t.expr ?? '');
    if (m && t.instant) {
      modes[String(t.legendFormat ?? '').split(' ')[0]] = m[1];
    }
  }
  return modes;
};

describe.each(SOURCES)('%s data-source copies', (uid) => {
  const source = read(`${uid}.json`);
  const panel = source.panels[0];

  test.each(COPIES)('%s keeps the map and reads its own data source', (suffix, dsUid, dsName, dsType) => {
    const copy = read(`${uid}-${suffix}.json`);
    expect(copy.uid).toBe(`${uid}-${suffix}`);
    // The data source first, so a truncated title still says which one.
    expect(copy.title).toBe(`${dsName} · ${source.title}`);
    expect(copy.tags).toEqual([...source.tags, dsName.toLowerCase()]);
    const copied = copy.panels[0];
    expect(copied.datasource).toEqual({ type: dsType, uid: dsUid });
    expect(copied.targets.length).toBeGreaterThan(0);
    for (const t of copied.targets) {
      expect(t.datasource).toEqual({ type: dsType, uid: dsUid });
    }
    // Its own scenario's series, not another demo's.
    expect(selectedScenarios(suffix, copied.targets)).toEqual(copied.targets.map(() => SCENARIOS[uid]));

    const expected = JSON.parse(JSON.stringify(panel.options.weathermap));
    const modes = overTimeModes(panel);
    for (const link of expected.links) {
      for (const metric of link.tooltipMetrics ?? []) {
        const mode = modes[String(metric.queryA ?? metric.queryZ ?? '').split(' ')[0]];
        if (mode && metric.valueMappingMode === undefined) {
          metric.valueMappingMode = mode;
        }
      }
    }
    for (const node of expected.nodes) {
      if (node.statusQuery && node.statusValueMappingMode === undefined) {
        node.statusValueMappingMode = 'last';
      }
    }
    expect(copied.options.weathermap).toEqual(expected);
  });
});

// The bridge names each optical sample with a formula that must reproduce the
// Prometheus dashboard's legend for that metric, or the copies' bindings miss.
// Read both sides: the OPTICAL table in testing/bridge/bridge.py and every
// target of the Prometheus demos.
describe('bridge series names match the Prometheus legends', () => {
  const bridge = fs.readFileSync(path.join(__dirname, '..', 'testing', 'bridge', 'bridge.py'), 'utf8');
  const table = /^OPTICAL = \{\n([\s\S]*?)^\}/m.exec(bridge)?.[1] ?? '';
  const OPTICAL: Record<string, { scenario: string; legend: string }> = {};
  for (const m of table.matchAll(/^\s+"(\w+)": \("(\w+)", lambda l: f"([^"]*)"\),$/gm)) {
    // f"RX {l.get('span','')} {l.get('direction','')}" -> "RX {{span}} {{direction}}"
    OPTICAL[m[1]] = { scenario: m[2], legend: m[3].replace(/\{l\.get\('(\w+)',\s*''\)\}/g, '{{$1}}') };
  }

  test('the OPTICAL table parses', () => {
    expect(Object.keys(OPTICAL).length).toBeGreaterThan(0);
  });

  const targets = SOURCES.flatMap((uid) =>
    read(`${uid}.json`).panels[0].targets.map((t: any) => [uid, t.expr, t.legendFormat] as [string, string, string])
  );
  test.each(targets)('%s: %s -> %s', (uid, expr, legend) => {
    const family = /\bwm_\w+/.exec(expr)?.[0] ?? expr;
    expect(OPTICAL[family]).toEqual({ scenario: SCENARIOS[uid], legend });
  });
});
