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

test.each(['prometheus', 'zabbix-server', 'zabbix-web'])('%s uses a fixed patch image version', (service) => {
  expect(compose.services[service].image).toMatch(/:(?:alpine-|v)?\d+\.\d+\.\d+$/);
});

test('standalone Grafana builds have a fixed default version', () => {
  const dockerfile = fs.readFileSync(path.join(testing, 'grafana', 'Dockerfile'), 'utf8');
  const version = dockerfile.match(/^ARG GRAFANA_VERSION="([^"]+)"$/m)?.[1];
  expect(version).toMatch(/^\d+\.\d+\.\d+$/);
});
