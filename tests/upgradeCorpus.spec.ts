import { test, expect } from '@grafana/plugin-e2e';
import { APIRequestContext, Page } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { corpusOptions, corpusSeries } from '../src/test/upgradeCorpusData';

// Upgrade corpus (#559) in a real Grafana: a few saved maps from past
// releases, loaded the way a user who upgrades the plugin loads them. The
// jest suite (src/test/upgradeCorpusSuite.tsx) checks the whole corpus against the
// last release's output; this checks that Grafana itself agrees on a sample:
// - the map draws, with as many links as the release drew (baseline.json);
// - nothing breaks the panel;
// - a map the release did not write back stays exactly as saved in the
//   dashboard Grafana would save (no "unsaved changes" on load).

const CORPUS = path.join(__dirname, '..', 'src', 'test', 'upgrade-corpus');
const baseline = JSON.parse(fs.readFileSync(path.join(CORPUS, 'baseline.json'), 'utf8'));

// An unversioned demo from v1.0.0, a v5 map from the original plugin, a
// signed optical map from v1.7.0, a user's map from issue #364, a large rack
// map from v1.5.12, and a map saved by a future release.
const SAMPLE = [
  'v1.0.0-all_dashboards',
  'schema-v05',
  'v1.7.0-optical-levels',
  'issue-364',
  'v1.5.12-rack-cabling',
  'future-v15-complete',
];

const DATASOURCE = { name: 'WM E2E TestData', type: 'grafana-testdata-datasource', uid: 'wm-e2e-testdata' };

// The corpus map as a dashboard: one TestData series per query it binds,
// named as bound, with the values the jest harness uses.
const dashboardFor = (id: string) => {
  const panel = JSON.parse(fs.readFileSync(path.join(CORPUS, 'maps', `${id}.json`), 'utf8'));
  const options = corpusOptions(panel);
  const targets = corpusSeries(options.weathermap).map((s, i) => ({
    refId: `Q${i}`,
    datasource: { type: DATASOURCE.type, uid: DATASOURCE.uid },
    scenarioId: 'csv_metric_values',
    stringInput: s.values.join(','),
    alias: s.name,
  }));
  return {
    uid: `wm-e2e-upg-${id}`.replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 40),
    title: `Upgrade corpus ${id}`,
    time: { from: 'now-1h', to: 'now' },
    templating: {
      list: ['host', 'site'].map((name) => ({
        name,
        type: 'custom',
        query: `${name}-1`,
        current: { text: `${name}-1`, value: `${name}-1` },
      })),
    },
    panels: [
      {
        id: 1,
        type: 'tamirsuliman-weathermap-panel',
        title: id,
        gridPos: { x: 0, y: 0, w: 24, h: 20 },
        datasource: { type: DATASOURCE.type, uid: DATASOURCE.uid },
        targets,
        options,
      },
    ],
  };
};

const provision = async (request: APIRequestContext, dashboard: object) => {
  const ds = await request.post('/api/datasources', { data: { ...DATASOURCE, access: 'proxy' } });
  // 409: already created by an earlier test in this run.
  expect([200, 409]).toContain(ds.status());
  const dash = await request.post('/api/dashboards/db', { data: { dashboard, overwrite: true } });
  expect(dash.status()).toBe(200);
};

// The panel options in the dashboard Grafana would save right now: Scenes
// dashboards expose it on the scene, the older architecture through
// grafanaRuntime. Null when this Grafana exposes neither.
const optionsGrafanaWouldSave = (page: Page) =>
  page.evaluate(() => {
    const w = window as any;
    const scene = w.__grafanaSceneContext;
    const model = scene?.getSaveModel ? scene.getSaveModel() : w.grafanaRuntime?.getDashboardSaveModel?.();
    const find = (o: any): unknown => {
      if (!o || typeof o !== 'object') {
        return undefined;
      }
      if (o.options?.weathermap !== undefined) {
        return o.options;
      }
      for (const k of Object.keys(o)) {
        const hit = find(o[k]);
        if (hit !== undefined) {
          return hit;
        }
      }
      return undefined;
    };
    return model ? (find(model) ?? null) : null;
  });

test.describe('Upgrade corpus', () => {
  for (const id of SAMPLE) {
    test(`${id} loads as the last release loaded it`, async ({ page, request, gotoDashboardPage }) => {
      const dashboard = dashboardFor(id);
      await provision(request, dashboard);
      await gotoDashboardPage({ uid: dashboard.uid });

      await expect(page.locator('svg[id^="nw-"]')).toBeVisible({ timeout: 20000 });
      await expect(page.getByText(/An unexpected error happened|Panel plugin error/)).toHaveCount(0);

      const expected = baseline.results[id];
      await expect(page.getByTestId('link')).toHaveCount(expected.render.view.counts.link ?? 0);

      if (expected.load.calls === 0) {
        // Give a write-back time to happen before reading the model.
        await page.waitForTimeout(1000);
        const saved = await optionsGrafanaWouldSave(page);
        test.skip(saved === null, 'this Grafana exposes no dashboard save model');
        expect(saved).toEqual(dashboard.panels[0].options);
      }
    });
  }
});
