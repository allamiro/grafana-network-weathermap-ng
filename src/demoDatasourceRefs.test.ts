// Every demo dashboard must reference its data sources by uid, with the uid
// and type they are provisioned with (#578). A public dashboard ("Share
// externally") runs the panel's queries on the Grafana server from the saved
// JSON, and the server can't resolve a data source by name: a demo saying
// `"datasource": "Prometheus"` shows a query error, n/a on every link and
// every node DOWN once shared, though the normal dashboard page works.
import fs from 'fs';
import path from 'path';

const root = path.join(__dirname, '..', 'testing', 'grafana');
const dashboardsDir = path.join(root, 'dashboards');
const datasourcesDir = path.join(root, 'provisioning', 'datasources');

type Provisioned = { name: string; uid?: string; type?: string; file: string };

// The provisioning files are flat lists (`datasources:` then `  - name: …`
// items with four-space keys), so a line reader is enough.
const provisioned: Provisioned[] = fs
  .readdirSync(datasourcesDir)
  .filter((f) => /\.ya?ml$/.test(f))
  .sort()
  .flatMap((file) => {
    const items: Provisioned[] = [];
    for (const line of fs.readFileSync(path.join(datasourcesDir, file), 'utf8').split('\n')) {
      const item = /^ {2}- name: *(.+?) *$/.exec(line);
      if (item) {
        items.push({ name: item[1], file });
        continue;
      }
      const key = /^ {4}(uid|type): *(\S+) *$/.exec(line);
      if (key && items.length) {
        items[items.length - 1][key[1] as 'uid' | 'type'] = key[2].replace(/^["']|["']$/g, '');
      }
    }
    return items;
  });

// Grafana's own pseudo data source, used by the built-in annotations.
const BUILT_IN: Record<string, string> = { '-- Grafana --': 'grafana' };

const typeOf = (uid: string): string | undefined => BUILT_IN[uid] ?? provisioned.find((ds) => ds.uid === uid)?.type;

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

const problem = (ref: unknown): string | undefined => {
  if (typeof ref === 'string') {
    return `a name (${JSON.stringify(ref)}), not a {type, uid} reference`;
  }
  if (!ref || typeof ref !== 'object') {
    return `not a {type, uid} reference: ${JSON.stringify(ref)}`;
  }
  const { uid, type } = ref as { uid?: unknown; type?: unknown };
  if (typeof uid !== 'string' || !uid) {
    return `no uid: ${JSON.stringify(ref)}`;
  }
  const expected = typeOf(uid);
  if (!expected) {
    return `uid ${JSON.stringify(uid)} is not a provisioned data source`;
  }
  if (type !== expected) {
    return `uid ${JSON.stringify(uid)} has type ${JSON.stringify(type)}, provisioned as ${JSON.stringify(expected)}`;
  }
  return undefined;
};

const panelsOf = (d: any): any[] => (d.panels ?? []).flatMap((p: any) => [p, ...panelsOf(p)]);

const files = fs
  .readdirSync(dashboardsDir)
  .filter((f) => f.endsWith('.json'))
  .sort();

describe('provisioned data sources', () => {
  test('the provisioning files were read', () => {
    expect(provisioned.length).toBeGreaterThanOrEqual(8);
    expect(provisioned.map((ds) => ds.name)).toContain('Prometheus');
  });

  test.each(provisioned.map((ds) => [ds.name, ds] as [string, Provisioned]))(
    '%s has a fixed uid and a type',
    (_, ds) => {
      expect({ file: ds.file, uid: ds.uid, type: ds.type }).toEqual({
        file: ds.file,
        uid: expect.stringMatching(/^[\w-]+$/),
        type: expect.stringMatching(/^[\w-]+$/),
      });
    }
  );

  test('no two data sources share a uid', () => {
    const uids = provisioned.map((ds) => ds.uid);
    expect(new Set(uids).size).toBe(uids.length);
  });
});

describe('demo dashboards reference data sources by provisioned uid', () => {
  test('the dashboards were read', () => {
    expect(files.length).toBeGreaterThanOrEqual(26);
  });

  test.each(files)('%s', (file) => {
    const dashboard = JSON.parse(fs.readFileSync(path.join(dashboardsDir, file), 'utf8'));
    const problems = references(dashboard, file)
      .map(([at, ref]) => [at, problem(ref)])
      .filter(([, p]) => p)
      .map(([at, p]) => `${at}: ${p}`);
    // A panel with queries but no data source of its own uses the default
    // one on the dashboard page, but its public dashboard query fails ("Query
    // does not contain a valid data source identifier" on Grafana 12.4).
    for (const p of panelsOf(dashboard)) {
      if ((p.targets ?? []).length && !p.datasource) {
        problems.push(`${file} panel ${p.id} (${p.title}): queries but no data source`);
      }
    }
    expect(problems).toEqual([]);
  });
});
