// The demo grants anonymous Admin access, so published services must stay on
// this machine. Parse the actual Compose model so new services are checked too.
import fs from 'fs';
import path from 'path';
import { parse } from 'yaml';

const testing = path.join(__dirname, '..', 'testing');
const compose = parse(fs.readFileSync(path.join(testing, 'docker-compose.yml'), 'utf8')) as {
  services: Record<string, { image?: string; ports?: Array<string | number | { host_ip?: string; target: number }> }>;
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

test.each(['prometheus', 'zabbix-server', 'zabbix-web', 'influxdb', 'elasticsearch', 'mysql-wm', 'graphite'])(
  '%s uses a fixed patch image version',
  (service) => {
    expect(compose.services[service].image).toMatch(/:(?:alpine-|v)?\d+\.\d+\.\d+(?:-\d+)?$/);
  }
);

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

test('the Zabbix data source plugin is installed at a fixed version', () => {
  const grafana = compose.services.grafana as unknown as { build: { args: Record<string, string> } };
  expect(grafana.build.args.GF_INSTALL_PLUGINS).toMatch(/^alexanderzobnin-zabbix-app \d+\.\d+\.\d+$/);
});

test('standalone Grafana builds have a fixed default version', () => {
  const dockerfile = fs.readFileSync(path.join(testing, 'grafana', 'Dockerfile'), 'utf8');
  const version = dockerfile.match(/^ARG GRAFANA_VERSION="([^"]+)"$/m)?.[1];
  expect(version).toMatch(/^\d+\.\d+\.\d+$/);
});
