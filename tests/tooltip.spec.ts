import { test, expect } from '@grafana/plugin-e2e';
import { Locator, Page } from '@playwright/test';
import dashboard from './fixtures/tooltip-dashboard.json';
import widthDashboard from './fixtures/tooltip-width-dashboard';

// Link and node tooltips on real Grafana (#375, #377, #380).
//
// The fixture dashboard queries TestData's raw_frame scenario (it runs in the
// browser, so no backend data is needed) for the shape that broke in #375: a
// "Traffic" frame with two labelled value fields bound to the link's A and Z
// sides, next to a differently named "Link Status" frame. Grafana prefixes
// display names with the frame name only when frame names differ, so the full
// panel binds "Traffic value router-a: 1010x" while the tooltip graph only
// sees Traffic frames; before the fix, hovering cached the prefix-less name
// back into data.series and the next hover, link values and node status lost
// their bindings.
//
// tests/global-setup.ts provisions the dashboard and its TestData data source
// once per run, before any worker starts (#551).

const firstLink = (page: Page) => page.getByTestId('link').first().locator(':scope > *').first();

const hoverAway = (page: Page) => page.mouse.move(2, 2);

// The link tooltip is the parent of its "Usage - ..." line; the graph is a
// sibling of that line.
const linkTooltip = (page: Page): Locator => page.getByText(/^Usage - /).locator('xpath=..');

test.describe('Tooltips', () => {
  test.beforeEach(async ({ gotoDashboardPage }) => {
    await gotoDashboardPage({ uid: dashboard.uid });
  });

  test('the link tooltip shows values and its graph on every hover (#375)', async ({ page }) => {
    // The link's first child is its hit area (transparent, so Playwright calls
    // it hidden); wait for the map, then hover the hit area with force.
    await expect(page.locator('svg[id^="nw-"]')).toBeVisible({ timeout: 20000 });
    const link = firstLink(page);

    for (let hover = 1; hover <= 3; hover++) {
      await link.hover({ force: true });
      const tooltip = linkTooltip(page);
      await expect(tooltip.getByText(/^Usage - /)).toHaveText(/40\s+b\/s/);
      await expect(tooltip.getByText(/^Usage - /)).toHaveText(/10\s+b\/s/);
      // The graph is a uPlot canvas inside the tooltip.
      await expect(tooltip.locator('canvas').first()).toBeVisible();
      await hoverAway(page);
      await expect(page.getByText(/^Usage - /)).toHaveCount(0);
    }
  });

  test('node status keeps resolving after a link hover (#377)', async ({ page }) => {
    // Node B's status is bound to "Traffic value router-a: 10105" (value 10,
    // so up). An unresolved status query falls back to statusDown (#ff0000),
    // which is what a corrupted cached name produced. The panel re-renders
    // when the hover ends, so no refresh is needed; a refresh would re-query
    // fresh frames and hide the bug.
    const svg = page.locator('svg[id^="nw-"]');
    await expect(svg).toBeVisible({ timeout: 20000 });
    const downNodes = svg.locator('rect[stroke="#ff0000"]');
    await expect(downNodes).toHaveCount(0);

    for (let hover = 1; hover <= 2; hover++) {
      await firstLink(page).hover({ force: true });
      await expect(page.getByText(/^Usage - /)).toBeVisible();
      await hoverAway(page);
      await expect(page.getByText(/^Usage - /)).toHaveCount(0);
      await expect(downNodes).toHaveCount(0);
    }
    await expect(svg.getByText(/^10\s+b\/s$/).first()).toBeVisible();
    await expect(svg).not.toContainText('n/a');
  });

  test('a node tooltip metric without a unit shows the bare number (#380)', async ({ page }) => {
    const node = page.locator('svg[id^="nw-"]').getByText('Node A', { exact: true });
    await expect(node).toBeVisible({ timeout: 20000 });
    await node.hover({ force: true });
    const tooltip = page.getByTestId('weathermap-node-tooltip');
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toContainText('Status: 1');
    await expect(tooltip).not.toContainText('undefined');
  });
});

// #631: an absolutely positioned box is only as wide as the room between its
// `left` and the panel's right edge, and the left flip is a transform, which
// doesn't change layout. Hovered near the panel's right edge, the link tooltip
// wrapped into a narrow column. Its width must not depend on where it opens,
// so it is measured with the panel wide (the link mid-panel, plenty of room)
// and narrow (the link's right end close to the panel's right edge), on a
// fixture whose rows are wider than the tooltip's graph.
test.describe('Tooltip width', () => {
  // A point `fraction` of the way along the first link's hit area, in page px.
  const pointOnLink = (page: Page, fraction: number) =>
    firstLink(page).evaluate((el, f) => {
      const shape = el as unknown as SVGGeometryElement;
      const p = shape.getPointAtLength(shape.getTotalLength() * f);
      const m = shape.getScreenCTM()!;
      return { x: p.x * m.a + p.y * m.c + m.e, y: p.x * m.b + p.y * m.d + m.f };
    }, fraction);

  const tooltipBoxAt = async (page: Page, fraction: number) => {
    await expect(page.locator('svg[id^="nw-"]')).toBeVisible({ timeout: 20000 });
    await hoverAway(page);
    const { x, y } = await pointOnLink(page, fraction);
    await page.mouse.move(x, y);
    const tooltip = page.getByTestId('weathermap-link-tooltip');
    await expect(tooltip.locator('canvas').first()).toBeVisible();
    return { cursorX: x, box: (await tooltip.boundingBox())! };
  };

  test("a tooltip near the panel's right edge is as wide as one with room to spare (#631)", async ({
    page,
    gotoDashboardPage,
  }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await gotoDashboardPage({ uid: widthDashboard.uid });
    const roomy = (await tooltipBoxAt(page, 0.5)).box;

    await page.setViewportSize({ width: 600, height: 900 });
    await gotoDashboardPage({ uid: widthDashboard.uid });
    const { cursorX, box: nearEdge } = await tooltipBoxAt(page, 0.95);
    const panel = (await page.getByTestId('weathermap-link-tooltip').locator('xpath=..').boundingBox())!;
    // The tooltip opens 14 px right of the cursor. The room from there to the
    // panel's right edge is less than the tooltip's width, so this is the hover
    // that used to wrap.
    expect(panel.x + panel.width - (cursorX + 14)).toBeLessThan(roomy.width);
    expect(Math.abs(nearEdge.width - roomy.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(nearEdge.height - roomy.height)).toBeLessThanOrEqual(1);
  });
});
