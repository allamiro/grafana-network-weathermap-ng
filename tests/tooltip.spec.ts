import { test, expect } from './support';
import { Locator, Page } from '@playwright/test';
import dashboard from './fixtures/tooltip-dashboard.json';
import longLabelDashboard, { LONG_LABEL_A, LONG_LABEL_B } from './fixtures/tooltip-long-label-dashboard';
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

  test('the first chart opens without a loading message and stays open while inspecting both series', async ({
    page,
  }) => {
    const link = firstLink(page);
    await expect(link).toBeAttached();
    await page.evaluate(() => {
      const observer = new MutationObserver(() => {
        if (
          document
            .querySelector('[data-testid="weathermap-link-tooltip"]')
            ?.textContent?.includes('Loading plugin panel')
        ) {
          document.body.dataset.tooltipShowedLoading = 'true';
        }
      });
      observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    });
    await link.hover({ force: true });
    const plot = linkTooltip(page).locator('.u-over');
    await expect(plot).toBeVisible();
    await expect(page.locator('body')).not.toHaveAttribute('data-tooltip-showed-loading', 'true');
    const range = dashboard.time;
    const panelZone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
    for (const endpoint of [range.from, range.to]) {
      const label = new Date(endpoint).toLocaleTimeString('en-GB', { timeZone: panelZone });
      await expect(linkTooltip(page).getByText(label, { exact: true })).toBeVisible();
    }
    await plot.hover({ position: { x: 2, y: 10 } });
    await expect(page.getByText(/router-a: 10104/).last()).toBeVisible();
    await expect(page.getByText(/router-a: 10105/).last()).toBeVisible();
    await hoverAway(page);
    await expect(linkTooltip(page)).toHaveCount(0);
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

  test('the corner timestamp lets the pointer through to the map under it (#657)', async ({ page }) => {
    // The timestamp is laid over the map's bottom-right corner. A pointer
    // there must reach the map, so a node or link under the timestamp can be
    // hovered and clicked.
    const svg = page.locator('svg[id^="nw-"]');
    await expect(svg).toBeVisible({ timeout: 20000 });
    const timestamp = svg.locator('xpath=..').getByText(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    await expect(timestamp).toBeVisible();
    // elementFromPoint only sees the viewport: bring the panel's bottom edge
    // into it first.
    await timestamp.scrollIntoViewIfNeeded();
    const box = (await timestamp.boundingBox())!;
    const hit = await page.evaluate(
      ([x, y]) => {
        const el = document.elementFromPoint(x, y);
        const map = document.querySelector('svg[id^="nw-"]');
        return { inMap: !!el && !!map && map.contains(el), tag: el ? el.tagName.toLowerCase() : 'nothing' };
      },
      [box.x + box.width / 2, box.y + box.height / 2]
    );
    expect(hit, `the pointer landed on a ${hit.tag}`).toEqual(expect.objectContaining({ inMap: true }));
  });

  test('the color scale lets the pointer through to the map under it (#710)', async ({ page }) => {
    // The color scale is laid over the map, at the top-left on this fixture.
    // A pointer on it must reach the map, so a node or link under the scale
    // can be hovered and clicked, even through its transparent background.
    const svg = page.locator('svg[id^="nw-"]');
    await expect(svg).toBeVisible({ timeout: 20000 });
    const title = page.getByTestId('color-scale').getByText('Traffic Load');
    await expect(title).toBeVisible();
    await title.scrollIntoViewIfNeeded();
    const box = (await title.boundingBox())!;
    const hit = await page.evaluate(
      ([x, y]) => {
        const el = document.elementFromPoint(x, y);
        const map = document.querySelector('svg[id^="nw-"]');
        return { inMap: !!el && !!map && map.contains(el), tag: el ? el.tagName.toLowerCase() : 'nothing' };
      },
      [box.x + box.width / 2, box.y + box.height / 2]
    );
    expect(hit, `the pointer landed on a ${hit.tag}`).toEqual(expect.objectContaining({ inMap: true }));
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
    // The strip between the graph's right edge and the tooltip's padding.
    const besideGraph = await tooltip.evaluate((el) => {
      const graph = el.querySelector('canvas')!.parentElement!.getBoundingClientRect();
      const { right } = el.getBoundingClientRect();
      const { paddingRight, borderRightWidth } = getComputedStyle(el);
      return right - parseFloat(borderRightWidth) - parseFloat(paddingRight) - graph.right;
    });
    return { cursorX: x, box: (await tooltip.boundingBox())!, besideGraph };
  };

  test("a tooltip near the panel's right edge is as wide as one with room to spare (#631)", async ({
    page,
    gotoDashboardPage,
  }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await gotoDashboardPage({ uid: widthDashboard.uid });
    const { box: roomy, besideGraph: roomyBesideGraph } = await tooltipBoxAt(page, 0.5);

    await page.setViewportSize({ width: 600, height: 900 });
    await gotoDashboardPage({ uid: widthDashboard.uid });
    const { cursorX, box: nearEdge, besideGraph } = await tooltipBoxAt(page, 0.95);
    const panel = (await page.getByTestId('weathermap-link-tooltip').locator('xpath=..').boundingBox())!;
    // The tooltip opens 14 px right of the cursor. The room from there to the
    // panel's right edge is less than the tooltip's width, so this is the hover
    // that used to wrap.
    expect(panel.x + panel.width - (cursorX + 14)).toBeLessThan(roomy.width);
    expect(Math.abs(nearEdge.width - roomy.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(nearEdge.height - roomy.height)).toBeLessThanOrEqual(1);
    // Its rows are wider than the graph: they wrap to the graph's width, so
    // no empty strip is left beside the graph, wherever the tooltip opens.
    expect(roomyBesideGraph).toBeLessThanOrEqual(1);
    expect(besideGraph).toBeLessThanOrEqual(1);
  });

  // Capped at the panel's width, a tooltip could still be overflowed by a
  // word wider than the panel: node labels with no spaces, on a phone-sized
  // panel. The headers are centred, so both ends of the word were cut off
  // ("ROUTER_01_…_BACKBONE_EXAMP"), and the rows and legend ran past the box.
  // Every line of text must now end inside the tooltip, and the tooltip
  // inside the panel.
  const textOutsideTooltip = (tooltip: Locator) =>
    tooltip.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const panel = el.parentElement!.getBoundingClientRect();
      const outside: string[] = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const line of Array.from(range.getClientRects())) {
          if (line.width > 0 && (line.left < box.left - 0.5 || line.right > box.right + 0.5)) {
            outside.push(`"${node.textContent!.slice(0, 24)}" ${line.left.toFixed(0)}..${line.right.toFixed(0)}`);
          }
        }
      }
      const inPanel = box.left >= panel.left - 0.5 && box.right <= panel.right + 0.5;
      return { outside, inPanel, box: `${box.left.toFixed(0)}..${box.right.toFixed(0)}` };
    });

  test('a label wider than the panel breaks inside the tooltip', async ({ page, gotoDashboardPage }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await gotoDashboardPage({ uid: longLabelDashboard.uid });
    await tooltipBoxAt(page, 0.5);
    const linkTip = page.getByTestId('weathermap-link-tooltip');
    await expect(linkTip).toContainText(LONG_LABEL_A);
    await expect(linkTip).toContainText(LONG_LABEL_B);
    const link = await textOutsideTooltip(linkTip);
    expect(link.outside, `link tooltip ${link.box}`).toEqual([]);
    expect(link.inPanel, `link tooltip ${link.box}`).toBe(true);

    await hoverAway(page);
    const label = (await page.locator('svg text', { hasText: LONG_LABEL_A }).first().boundingBox())!;
    await page.mouse.move(label.x + label.width / 2, label.y + label.height / 2);
    const nodeTip = page.getByTestId('weathermap-node-tooltip');
    await expect(nodeTip).toContainText(LONG_LABEL_A);
    const node = await textOutsideTooltip(nodeTip);
    expect(node.outside, `node tooltip ${node.box}`).toEqual([]);
    expect(node.inPanel, `node tooltip ${node.box}`).toBe(true);
  });

  // The rightmost canvas column holding label ink, and the canvas width, in
  // the band below the plot where only the time labels are drawn (12 px font).
  const lastLabelInk = (page: Page) =>
    page
      .getByTestId('weathermap-link-tooltip')
      .locator('canvas')
      .first()
      .evaluate((el) => {
        const c = el as HTMLCanvasElement;
        const band = Math.round(12 * (c.height / c.getBoundingClientRect().height));
        const { data } = c.getContext('2d')!.getImageData(0, c.height - band, c.width, band);
        let right = -1;
        for (let y = 0; y < band; y++) {
          for (let x = 0; x < c.width; x++) {
            if (data[(y * c.width + x) * 4 + 3] > 0) {
              right = Math.max(right, x);
            }
          }
        }
        return { right, width: c.width };
      });

  // This fixture's range ends on the hour, so the last tick is on the graph's
  // right edge. uPlot centres a label on its tick, and Grafana leaves 8 px:
  // half the label was cut off ("20:0"). Its ink must end inside the canvas.
  test("the graph's last time label is whole when the range ends on the hour", async ({ page, gotoDashboardPage }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await gotoDashboardPage({ uid: widthDashboard.uid });
    await tooltipBoxAt(page, 0.5);
    const ink = await lastLabelInk(page);
    expect(ink.right).toBeGreaterThan(0);
    expect(ink.right).toBeLessThan(ink.width - 1);
  });

  test.describe('in UTC', () => {
    test.use({ timezoneId: 'UTC' });

    // Two days ending at midnight: the last label reads "01/01 00:00" on a
    // wider plot and "01/01" on a narrower one. uPlot sizes the plot in
    // cycles, and padding fitted to each cycle's label flipped between the
    // two, so the last cycle drew "01/01 00:00" in the room for "01/01".
    test("the graph's last time label is whole when its format depends on the room", async ({
      page,
      gotoDashboardPage,
    }) => {
      await page.setViewportSize({ width: 1600, height: 900 });
      const range = { from: String(Date.UTC(2025, 11, 30)), to: String(Date.UTC(2026, 0, 1)) };
      await gotoDashboardPage({ uid: widthDashboard.uid, queryParams: new URLSearchParams(range) });
      await tooltipBoxAt(page, 0.5);
      const ink = await lastLabelInk(page);
      expect(ink.right).toBeGreaterThan(0);
      expect(ink.right).toBeLessThan(ink.width - 1);
    });
  });
});
