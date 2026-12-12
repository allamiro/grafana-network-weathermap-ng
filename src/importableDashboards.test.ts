// The dashboards in tools/ are imported by hand (Dashboards > New > Import),
// and Grafana's import asks for each data source declared in `__inputs`, then
// replaces its `${DS_…}` placeholder with the uid of the one picked. A
// reference that names a data source instead ("Prometheus") is never
// replaced: imported into a Grafana whose data source has another name, the
// panel shows "Datasource Prometheus was not found" (#629).
import fs from 'fs';
import path from 'path';

const toolsDir = path.join(__dirname, '..', 'tools');

const jsonFiles = (dir: string): string[] =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) =>
      e.isDirectory() ? jsonFiles(path.join(dir, e.name)) : e.name.endsWith('.json') ? [path.join(dir, e.name)] : []
    )
    .sort();

// Every `datasource` value in a dashboard, with where it is.
const references = (node: unknown, at: string, out: Array<[string, unknown]> = []): Array<[string, unknown]> => {
  if (Array.isArray(node)) {
    node.forEach((v, i) => references(v, `${at}[${i}]`, out));
  } else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      if (k === 'datasource') {
        out.push([`${at}.${k}`, v]);
      }
      references(v, `${at}.${k}`, out);
    }
  }
  return out;
};

const importable = jsonFiles(toolsDir)
  .map((file) => ({ file: path.relative(toolsDir, file), dashboard: JSON.parse(fs.readFileSync(file, 'utf8')) }))
  .filter(({ dashboard }) => Array.isArray(dashboard.__inputs));

test('the importable dashboards were found', () => {
  expect(importable.map(({ file }) => file)).toEqual(
    expect.arrayContaining([
      path.join('bgp', 'bgp-fleet-overview.json'),
      path.join('bgp', 'bgp-neighbor-map.example.json'),
      path.join('bgp', 'bgp-session-detail.json'),
    ])
  );
});

// The data source inputs a dashboard declares: each placeholder and its plugin type.
const inputsOf = (dashboard: any): Record<string, string> =>
  Object.fromEntries(
    (dashboard.__inputs ?? [])
      .filter((i: any) => i.type === 'datasource')
      .map((i: any) => [`\${${i.name}}`, i.pluginId])
  );

// Grafana's built-in data sources, by uid, and the types they are referenced
// with. Every Grafana has them, so import never asks for one; Grafana's export
// writes the built-in annotation as {"type": "grafana", "uid": "-- Grafana --"}.
const BUILT_IN: Record<string, string[]> = {
  '-- Grafana --': ['grafana', 'datasource'],
  grafana: ['grafana', 'datasource'],
  '-- Mixed --': ['datasource'],
  '-- Dashboard --': ['datasource'],
};

const has = (o: object, key: string) => Object.prototype.hasOwnProperty.call(o, key);

// What keeps a dashboard from importing anywhere: each data source reference
// that isn't one of its inputs.
const problemsIn = (dashboard: any, file: string): string[] => {
  const inputs = inputsOf(dashboard);
  return references(dashboard, file).flatMap(([at, ref]) => {
    // The placeholder alone, or as the uid of a {type, uid} reference.
    const uid = typeof ref === 'string' ? ref : (ref as any)?.uid;
    const type = typeof ref === 'string' ? undefined : (ref as any)?.type;
    if (typeof uid === 'string' && has(BUILT_IN, uid)) {
      return type === undefined || BUILT_IN[uid].includes(type)
        ? []
        : [
            `${at}: type ${JSON.stringify(type)}, but ${uid} is Grafana's built-in ${BUILT_IN[uid].join(' or ')} data source`,
          ];
    }
    if (typeof uid !== 'string' || !has(inputs, uid)) {
      return [`${at}: ${JSON.stringify(ref)} is not one of the inputs ${Object.keys(inputs).join(', ')}`];
    }
    if (type !== undefined && type !== inputs[uid]) {
      return [`${at}: type ${JSON.stringify(type)}, but ${uid} is a ${inputs[uid]} input`];
    }
    return [];
  });
};

describe('the import check', () => {
  const dashboard = (refs: { annotation?: unknown; panel: unknown }) => ({
    __inputs: [{ name: 'DS_PROMETHEUS', type: 'datasource', pluginId: 'prometheus' }],
    annotations: {
      list:
        refs.annotation === undefined
          ? []
          : [{ builtIn: 1, datasource: refs.annotation, name: 'Annotations & Alerts' }],
    },
    panels: [{ datasource: refs.panel, targets: [{ refId: 'A', datasource: refs.panel }] }],
  });

  test.each([
    ['the placeholder', '${DS_PROMETHEUS}'],
    ['the placeholder as a {type, uid} reference', { type: 'prometheus', uid: '${DS_PROMETHEUS}' }],
  ])('accepts %s', (_, ref) => {
    expect(problemsIn(dashboard({ panel: ref }), 'x.json')).toEqual([]);
  });

  // Every Grafana has its built-in data sources, so import never asks for
  // them: Grafana's own export writes the built-in annotation this way.
  test.each([
    ['the built-in annotation', { type: 'grafana', uid: '-- Grafana --' }],
    ['the built-in annotation, by its pre-uid name', '-- Grafana --'],
  ])('accepts %s', (_, annotation) => {
    expect(problemsIn(dashboard({ annotation, panel: '${DS_PROMETHEUS}' }), 'x.json')).toEqual([]);
  });

  test.each([
    ['-- Mixed --', { type: 'datasource', uid: '-- Mixed --' }],
    ['-- Dashboard --', { type: 'datasource', uid: '-- Dashboard --' }],
    ['the Grafana data source', { type: 'datasource', uid: 'grafana' }],
  ])('accepts a panel on %s', (_, ref) => {
    const d: any = dashboard({ panel: '${DS_PROMETHEUS}' });
    d.panels[0].datasource = ref;
    expect(problemsIn(d, 'x.json')).toEqual([]);
  });

  test.each([
    ['a data source by name', 'Prometheus'],
    ['a fixed uid', { type: 'prometheus', uid: 'prometheus-wm' }],
    ['an input with the wrong type', { type: 'loki', uid: '${DS_PROMETHEUS}' }],
    ['a built-in uid with another type', { type: 'prometheus', uid: '-- Grafana --' }],
    ['a name that is also an Object key', 'constructor'],
  ])('rejects %s', (_, ref) => {
    expect(problemsIn(dashboard({ panel: ref }), 'x.json')).toHaveLength(2);
  });
});

describe.each(importable.map(({ file, dashboard }) => [file, dashboard] as [string, any]))('%s', (file, dashboard) => {
  test('declares a data source input', () => {
    expect(Object.keys(inputsOf(dashboard)).length).toBeGreaterThan(0);
  });

  test('references data sources only through its inputs', () => {
    expect(problemsIn(dashboard, file)).toEqual([]);
  });
});
