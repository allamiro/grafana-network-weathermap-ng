// The demo grants anonymous Admin access, so published services must stay on
// this machine. Parse the actual Compose model so new services are checked too.
import fs from 'fs';
import path from 'path';
import { parse } from 'yaml';

const testing = path.join(__dirname, '..', 'testing');
const compose = parse(fs.readFileSync(path.join(testing, 'docker-compose.yml'), 'utf8')) as {
  services: Record<
    string,
    { image?: string; profiles?: string[]; ports?: Array<string | number | { host_ip?: string; target: number }> }
  >;
};

test('all published demo ports bind only to IPv4 loopback', () => {
  const published = Object.entries(compose.services).flatMap(([service, config]) =>
    (config.ports ?? []).map((port) => ({ service, port }))
  );
  expect(published.length).toBeGreaterThan(0);
  const exposed = published.filter(({ port }) =>
    typeof port === 'object'
      ? port.host_ip !== '127.0.0.1'
      : !/^127\.0\.0\.1:\d+:\d+(?:\/tcp|\/udp)?$/.test(String(port))
  );
  expect(exposed).toEqual([]);
});

test.each([
  'prometheus',
  'zabbix-server',
  'zabbix-web',
  'influxdb',
  'elasticsearch',
  'mysql-wm',
  'graphite',
  'loki',
  'victoriametrics',
  'mimir',
  'prometheus-agent',
  'influxdb3',
])('%s uses a fixed patch image version', (service) => {
  expect(compose.services[service].image).toMatch(/:(?:alpine-|v)?\d+\.\d+\.\d+(?:-\d+|-core)?$/);
});

// The data sources added in #556 add about 1 GB, so they are an opt-in profile
// for a laptop; the data-source check in CI must start them, or it would test
// their dashboards against nothing.
const EXTRA = ['loki', 'victoriametrics', 'mimir', 'prometheus-agent', 'influxdb3'];

test.each(EXTRA)('%s is in the optional "extra" profile', (service) => {
  expect(compose.services[service].profiles).toEqual(['extra']);
});

test('the data-source check starts the "extra" profile', () => {
  const workflow = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'datasources.yml'), 'utf8');
  const up = workflow.split('\n').find((line) => /docker compose .* up /.test(line)) ?? '';
  expect(up).toContain('--profile extra');
});

// PostgreSQL versions are major.minor: 16.16 is a fixed release, 16 rolls.
test.each(['zabbix-db', 'postgres-wm'])('%s uses a fixed PostgreSQL release', (service) => {
  expect(compose.services[service].image).toMatch(/:\d+\.\d+-alpine$/);
});

// The data-source check in CI builds these too, so a rolling base image could
// change it from one night to the next.
test.each(['exporter', 'bridge'])('the %s image builds from a fixed base version', (service) => {
  const dockerfile = fs.readFileSync(path.join(testing, service, 'Dockerfile'), 'utf8');
  expect(dockerfile).toMatch(/^FROM [\w./-]+:\d+\.\d+\.\d+-alpine$/m);
});

test('the Zabbix and Infinity data source plugins are installed at fixed versions', () => {
  const grafana = compose.services.grafana as unknown as { build: { args: Record<string, string> } };
  expect(grafana.build.args.GF_INSTALL_PLUGINS.split(',')).toEqual([
    expect.stringMatching(/^alexanderzobnin-zabbix-app \d+\.\d+\.\d+$/),
    expect.stringMatching(/^yesoreyeram-infinity-datasource \d+\.\d+\.\d+$/),
  ]);
});

test('standalone Grafana builds have a fixed default version', () => {
  const dockerfile = fs.readFileSync(path.join(testing, 'grafana', 'Dockerfile'), 'utf8');
  const version = dockerfile.match(/^ARG GRAFANA_VERSION="([^"]+)"$/m)?.[1];
  expect(version).toMatch(/^\d+\.\d+\.\d+$/);
});
