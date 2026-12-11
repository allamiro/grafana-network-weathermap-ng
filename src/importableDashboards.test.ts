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

describe.each(importable.map(({ file, dashboard }) => [file, dashboard] as [string, any]))('%s', (file, dashboard) => {
  // Each declared data source input: its placeholder and plugin type.
  const inputs: Record<string, string> = Object.fromEntries(
    dashboard.__inputs.filter((i: any) => i.type === 'datasource').map((i: any) => [`\${${i.name}}`, i.pluginId])
  );

  test('declares a data source input', () => {
    expect(Object.keys(inputs).length).toBeGreaterThan(0);
  });

  test('references data sources only through its inputs', () => {
    const problems = references(dashboard, file).flatMap(([at, ref]) => {
      // The placeholder alone, or as the uid of a {type, uid} reference.
      const uid = typeof ref === 'string' ? ref : (ref as any)?.uid;
      const type = typeof ref === 'string' ? undefined : (ref as any)?.type;
      if (typeof uid !== 'string' || !(uid in inputs)) {
        return [`${at}: ${JSON.stringify(ref)} is not one of the inputs ${Object.keys(inputs).join(', ')}`];
      }
      if (type !== undefined && type !== inputs[uid]) {
        return [`${at}: type ${JSON.stringify(type)}, but ${uid} is a ${inputs[uid]} input`];
      }
      return [];
    });
    expect(problems).toEqual([]);
  });
});
