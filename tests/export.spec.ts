import { test, expect } from '@grafana/plugin-e2e';
import { readFileSync } from 'fs';
import dashboard from './fixtures/sliders-dashboard.json';

// Export SVG and Export JSON download a file in a real browser. Downloads go
// through an anchor that is never put in the document, so the options pane
// holds no link without a destination (it held a hidden <a> with no href),
// and this checks that browsers still follow a click on such an anchor.

test('Export JSON and Export SVG download the map, and the Export options hold no link without a destination', async ({
  gotoPanelEditPage,
  page,
}) => {
  await gotoPanelEditPage({ dashboard: { uid: dashboard.uid }, id: '1' });
  const exportJson = page.getByRole('button', { name: 'Export JSON', exact: true });
  await exportJson.scrollIntoViewIfNeeded();

  // The option's own box: the nearest element holding both buttons and the
  // "Export Weathermap" heading.
  const option = page
    .locator('div')
    .filter({ hasText: 'Export Weathermap' })
    .filter({ has: page.getByRole('button', { name: 'Export SVG', exact: true }) })
    .last();
  await expect(option.locator('a:not([href])')).toHaveCount(0);

  const json = page.waitForEvent('download');
  await exportJson.click();
  const jsonFile = await json;
  expect(jsonFile.suggestedFilename()).toMatch(/^network-weathermap-.+\.json$/);
  const saved = JSON.parse(readFileSync((await jsonFile.path())!, 'utf8'));
  expect(saved.nodes.map((n: { label: string }) => n.label)).toEqual(['Node A', 'Node B']);

  const svg = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export SVG', exact: true }).click();
  const svgFile = await svg;
  expect(svgFile.suggestedFilename()).toMatch(/^network-weathermap-.+\.svg$/);
  const text = readFileSync((await svgFile.path())!, 'utf8');
  expect(text).toMatch(/^<\?xml/);
  expect(text).toContain('<svg');

  // Nothing was left behind in the page.
  await expect(option.locator('a')).toHaveCount(0);
});
