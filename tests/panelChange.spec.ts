import { test, expect } from './support';
import { Page } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { corpusOptions, corpusSeries } from '../src/test/upgradeCorpusData';

// Switching a knightss27 weathermap panel to Network Weathermap NG in the
// visualization picker keeps the map (#557). The map is one the original
// plugin v0.4.3 saved (src/test/upgrade-corpus/maps/upstream-v0.4.3-icons.json).
// It runs whether or not the original plugin is installed in the Grafana under
// test: installed, Grafana draws the old panel first; not installed, the panel
// shows "Panel plugin not found" until it is switched. Either way the map
// must come across: its nodes and links draw, its icons from this plugin
// (#722).

const MAP = path.join(__dirname, '..', 'src', 'test', 'upgrade-corpus', 'maps', 'upstream-v0.4.3-icons.json');
const DATASOURCE = { name: 'WM E2E TestData', type: 'grafana-testdata-datasource', uid: 'wm-e2e-testdata' };
const UID = 'wm-e2e-knightss27-switch';
const NODES = ['core-rtr', 'edge-fw', 'db-01', 'noc-pc', 'internet'];

const dashboard = () => {
  const panel = JSON.parse(fs.readFileSync(MAP, 'utf8'));
  const options = corpusOptions(panel);
  return {
    uid: UID,
    title: 'knightss27 panel to switch',
    time: { from: 'now-1h', to: 'now' },
    panels: [
      {
        id: 1,
        type: 'knightss27-weathermap-panel',
        title: 'Core network',
        gridPos: { x: 0, y: 0, w: 24, h: 20 },
        datasource: { type: DATASOURCE.type, uid: DATASOURCE.uid },
        // One TestData series per query the map binds, named as bound.
        targets: corpusSeries(options.weathermap).map((s, i) => ({
          refId: `Q${i}`,
          datasource: { type: DATASOURCE.type, uid: DATASOURCE.uid },
          scenarioId: 'csv_metric_values',
          stringInput: s.values.join(','),
          alias: s.name,
        })),
        options,
      },
    ],
  };
};

// The picker differs across Grafana versions (see panel.spec.ts).
const switchTo = async (panelEditPage: { setVisualization: (n: string) => Promise<void> }, page: Page) => {
  const changeViz = page.getByRole('button', { name: /Change visualization/i });
  const hasButton = await changeViz
    .waitFor({ state: 'visible', timeout: 5000 })
    .then(() => true)
    .catch(() => false);
  if (hasButton) {
    await changeViz.click({ timeout: 5000 });
    // Grafana 13 opens the picker on its Suggestions tab.
    const all = page.getByRole('tab', { name: 'All visualizations' });
    if (await all.isVisible()) {
      await all.click();
    }
    await page.getByText('Network Weathermap NG', { exact: true }).first().click();
  } else {
    await panelEditPage.setVisualization('Network Weathermap NG');
  }
};

test('switching a knightss27 panel in the visualization picker keeps the map (#557)', async ({
  page,
  request,
  gotoPanelEditPage,
}) => {
  const ds = await request.post('/api/datasources', { data: { ...DATASOURCE, access: 'proxy' } });
  expect([200, 409]).toContain(ds.status());
  const dash = await request.post('/api/dashboards/db', { data: { dashboard: dashboard(), overwrite: true } });
  expect(dash.status()).toBe(200);
  const oldPlugin = (await request.get('/api/plugins/knightss27-weathermap-panel/settings')).ok();
  test.info().annotations.push({ type: 'knightss27 installed', description: String(oldPlugin) });

  const panelEditPage = await gotoPanelEditPage({ dashboard: { uid: UID }, id: '1' });
  await switchTo(panelEditPage, page);

  const map = page.locator('svg[id^="nw-"]');
  await expect(map).toBeVisible({ timeout: 20000 });
  await expect(page.getByText(/An unexpected error happened|Panel plugin error/)).toHaveCount(0);
  // The saved map, not the two-node map a new panel starts with.
  for (const label of NODES) {
    await expect(map.getByText(label, { exact: true })).toBeVisible();
  }
  await expect(map.getByText('Node A', { exact: true })).toHaveCount(0);
  await expect(page.getByTestId('link')).toHaveCount(4);
  // Its icons load from this plugin, with or without the old one.
  const hrefs = await map.locator('image').evaluateAll((els) => els.map((e) => e.getAttribute('href')));
  expect(hrefs).toHaveLength(NODES.length);
  for (const href of hrefs) {
    expect(href).toMatch(/^public\/plugins\/tamirsuliman-weathermap-panel\/icons\//);
  }
  const loaded = await map.locator('image').evaluateAll((els) =>
    Promise.all(
      els.map(
        (e) =>
          new Promise<boolean>((resolve) => {
            const img = new Image();
            img.onload = () => resolve(true);
            img.onerror = () => resolve(false);
            img.src = e.getAttribute('href') ?? '';
          })
      )
    )
  );
  expect(loaded).toEqual(NODES.map(() => true));
});
