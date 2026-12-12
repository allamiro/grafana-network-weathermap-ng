// The optical demos' per-data-source copies (#468, #556) are generated from the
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
const SCENARIOS: Record<string, string> = {
  'wm-fttx-pon': 'pon',
  'wm-optical-levels': 'pon',
  'wm-dwdm-ring': 'dwdm',
  'wm-leaf-spine': 'leafspine',
  'wm-sdwan-overlay': 'sdwan',
  'wm-mpls-core': 'mpls',
  'wm-ix-peering': 'ix',
  'wm-cloud-hybrid': 'cloud',
};
const SOURCES = Object.keys(SCENARIOS);
// suffix, data source uid, the name the copy's title starts with, its tag, and
// the demos it has copies of: the data sources added in #556 have the optical
// levels demo only.
const COPIES: Array<[string, string, string, string, string[]]> = [
  ['influx', 'influxdb-wm', 'InfluxDB', 'influxdb', SOURCES],
  ['elastic', 'elastic-wm-optical', 'Elasticsearch', 'elasticsearch', SOURCES],
  ['zabbix', 'zabbix-wm', 'Zabbix', 'zabbix', SOURCES],
  ['postgres', 'postgres-wm', 'PostgreSQL', 'postgresql', SOURCES],
  ['mysql', 'mysql-wm', 'MySQL', 'mysql', SOURCES],
  ['graphite', 'graphite-wm', 'Graphite', 'graphite', SOURCES],
  ['infinity', 'infinity-wm', 'Infinity JSON', 'infinity', ['wm-optical-levels']],
  ['infinity-csv', 'infinity-wm', 'Infinity CSV', 'infinity', ['wm-optical-levels']],
  ['loki', 'loki-wm', 'Loki', 'loki', ['wm-optical-levels']],
  ['victoriametrics', 'victoria-wm', 'VictoriaMetrics', 'victoriametrics', ['wm-optical-levels']],
  ['mimir', 'mimir-wm', 'Mimir', 'mimir', ['wm-optical-levels']],
  ['influxdb3', 'influxdb3-wm', 'InfluxDB 3', 'influxdb3', ['wm-optical-levels']],
];
// Each copy's data source type, by uid: a copy references it by uid and type (#578).
const DS_TYPES: Record<string, string> = {
  'influxdb-wm': 'influxdb',
  'elastic-wm': 'elasticsearch',
  'elastic-wm-optical': 'elasticsearch',
  'zabbix-wm': 'alexanderzobnin-zabbix-datasource',
  'postgres-wm': 'grafana-postgresql-datasource',
  'mysql-wm': 'mysql',
  'graphite-wm': 'graphite',
  'infinity-wm': 'yesoreyeram-infinity-datasource',
  'loki-wm': 'loki',
  'victoria-wm': 'prometheus',
  'mimir-wm': 'prometheus',
  'influxdb3-wm': 'influxdb',
};
// VictoriaMetrics and Mimir answer PromQL: their copies keep the Prometheus
// queries, which select their own metrics instead of a scenario.
const PROMETHEUS_COMPATIBLE = ['victoriametrics', 'mimir'];

// The scenario a copy's query selects, read from each data source's query.
const selectedScenarios = (suffix: string, targets: any[]): string[] =>
  targets.map((t) => {
    const text = (() => {
      switch (suffix) {
        case 'infinity':
        case 'infinity-csv':
          return t.url_options?.params?.find((p: any) => p.key === 'scenario')?.value;
        case 'loki':
          return /scenario="([^"]+)"/.exec(t.expr ?? '')?.[1];
        case 'influxdb3':
          return /scenario = '([^']+)'/.exec(t.rawSql ?? '')?.[1];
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
  const copies = COPIES.filter(([, , , , sources]) => sources.includes(uid));

  test.each(copies)('%s keeps the map and reads its own data source', (suffix, dsUid, dsName, tag) => {
    const copy = read(`${uid}-${suffix}.json`);
    expect(copy.uid).toBe(`${uid}-${suffix}`);
    // The data source first, so a truncated title still says which one.
    expect(copy.title).toBe(`${dsName} · ${source.title}`);
    expect(copy.tags).toEqual([...source.tags, tag]);
    const copied = copy.panels[0];
    expect(copied.datasource).toEqual({ type: DS_TYPES[dsUid], uid: dsUid });
    expect(copied.targets.length).toBeGreaterThan(0);
    for (const t of copied.targets) {
      expect(t.datasource).toEqual({ type: DS_TYPES[dsUid], uid: dsUid });
    }
    if (PROMETHEUS_COMPATIBLE.includes(suffix)) {
      // The Prometheus queries and legends, on its own data source.
      expect(copied.targets).toEqual(
        panel.targets.map((t: any) => ({ ...t, datasource: { type: DS_TYPES[dsUid], uid: dsUid } }))
      );
    } else {
      // Its own scenario's series, not another demo's.
      expect(selectedScenarios(suffix, copied.targets)).toEqual(copied.targets.map(() => SCENARIOS[uid]));
    }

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

// The WAN demo's copies (#253, #556), from
// testing/scripts/generate-datasource-dashboards.py, keep the map exactly: the
// options are copied verbatim and only the queries change. The #556 data
// sources select the bridge's "wan" scenario, or keep the Prometheus queries.
describe('wm-wan-utilization data-source copies', () => {
  const panel = read('wm-wan-utilization.json').panels[0];
  const WAN: Array<[string, string]> = [
    ['influx', 'influxdb-wm'],
    ['elastic', 'elastic-wm'],
    ['zabbix', 'zabbix-wm'],
    ['postgres', 'postgres-wm'],
    ['mysql', 'mysql-wm'],
    ['graphite', 'graphite-wm'],
    ['infinity', 'infinity-wm'],
    ['infinity-csv', 'infinity-wm'],
    ['loki', 'loki-wm'],
    ['victoriametrics', 'victoria-wm'],
    ['mimir', 'mimir-wm'],
    ['influxdb3', 'influxdb3-wm'],
  ];

  test.each(WAN)('%s keeps the map and reads its own data source', (suffix, dsUid) => {
    const copy = read(`wm-wan-${suffix}.json`);
    expect(copy.uid).toBe(`wm-wan-${suffix}`);
    const copied = copy.panels[0];
    expect(copied.datasource).toEqual({ type: DS_TYPES[dsUid], uid: dsUid });
    expect(copied.options.weathermap).toEqual(panel.options.weathermap);
    for (const t of copied.targets) {
      expect(t.datasource).toEqual({ type: DS_TYPES[dsUid], uid: dsUid });
    }
    if (PROMETHEUS_COMPATIBLE.includes(suffix)) {
      expect(copied.targets).toEqual(
        panel.targets.map((t: any) => ({ ...t, datasource: { type: DS_TYPES[dsUid], uid: dsUid } }))
      );
    } else if (['infinity', 'infinity-csv', 'loki'].includes(suffix)) {
      expect(selectedScenarios(suffix, copied.targets)).toEqual(['wan']);
    }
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
