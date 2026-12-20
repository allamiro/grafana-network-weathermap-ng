import { FullConfig, request } from '@playwright/test';
import nodeDragDashboard from './fixtures/node-drag-dashboard';
import slidersDashboard from './fixtures/sliders-dashboard.json';
import timelineDashboard from './fixtures/timeline-dashboard';
import tooltipDashboard from './fixtures/tooltip-dashboard.json';
import tooltipLongLabelDashboard from './fixtures/tooltip-long-label-dashboard';
import tooltipWidthDashboard from './fixtures/tooltip-width-dashboard';
import touchDashboard from './fixtures/touch-dashboard.json';

// Fixtures that several tests share, provisioned once per run before any
// worker starts (#551). Posting them from each test's beforeEach raced between
// parallel workers: two POSTs creating the same dashboard at once get 409
// ("already exists") on current Grafana and 500 on 11.0.0, even with
// overwrite: true, and a POST while another worker has the dashboard open
// reloads it under that test. CI runs one worker, so only local runs with the
// default worker count hit it. Add a shared fixture dashboard here, not in a
// beforeEach.

export const TESTDATA_DATASOURCE = {
  name: 'WM E2E TestData',
  type: 'grafana-testdata-datasource',
  uid: 'wm-e2e-testdata',
};

const DASHBOARDS = [
  tooltipDashboard,
  tooltipWidthDashboard,
  tooltipLongLabelDashboard,
  slidersDashboard,
  touchDashboard,
  timelineDashboard,
  nodeDragDashboard,
];

export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects.find((p) => p.use.baseURL)?.use.baseURL;
  const api = await request.newContext({ baseURL });
  try {
    // The admin plugin-e2e logs in as. CI and the testing/ stack also allow
    // anonymous admin access, so a failed login is not an error by itself.
    await api.post('/login', {
      data: {
        user: process.env.GRAFANA_ADMIN_USER || 'admin',
        password: process.env.GRAFANA_ADMIN_PASSWORD || 'admin',
      },
    });

    const ds = await api.post('/api/datasources', { data: { ...TESTDATA_DATASOURCE, access: 'proxy' } });
    // 409: created by an earlier run against the same Grafana.
    if (![200, 409].includes(ds.status())) {
      throw new Error(`Creating the ${TESTDATA_DATASOURCE.name} data source failed: ${ds.status()} ${await ds.text()}`);
    }
    for (const dashboard of DASHBOARDS) {
      const res = await api.post('/api/dashboards/db', { data: { dashboard, overwrite: true } });
      if (res.status() !== 200) {
        throw new Error(`Provisioning dashboard ${dashboard.uid} failed: ${res.status()} ${await res.text()}`);
      }
    }
  } finally {
    await api.dispose();
  }
}
