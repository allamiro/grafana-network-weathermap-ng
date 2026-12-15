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
    // The hour's ticks under the chart: its start, its half and its end.
    const panelZone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
    const from = new Date(dashboard.time.from).getTime();
    for (const tick of [from, from + 30 * 60_000, new Date(dashboard.time.to).getTime()]) {
      const label = new Date(tick).toLocaleTimeString('en-GB', {
        timeZone: panelZone,
        hour: '2-digit',
        minute: '2-digit',
      });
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
// The chart is drawn in a copy of the theme whose text colour is the tooltip's
// (#492): white, on the default black tooltip. Grafana's readout over the data
// is drawn in that copy too, but on its own box in the dashboard's colours,
// light in the light theme. It reads because Grafana writes the readout in
// colours the copy leaves alone. Checked here on every Grafana version the
// suite runs on: white text on that light box would not be readable.
test.describe('Tooltip chart readout', () => {
  test('in the light theme the readout over the data is readable on its own box', async ({
    page,
    gotoDashboardPage,
  }) => {
    await gotoDashboardPage({ uid: dashboard.uid, queryParams: new URLSearchParams({ theme: 'light' }) });
    await firstLink(page).hover({ force: true });
    const plot = linkTooltip(page).locator('.u-over');
    await expect(plot).toBeVisible();
    await plot.hover({ position: { x: 2, y: 10 } });
    const value = page.getByText(/router-a: 10104/).last();
    await expect(value).toBeVisible();

    const readout = await value.evaluate((el) => {
      const rgba = (color: string) => (color.match(/[\d.]+/g) ?? []).map(Number);
      const luminance = ([r, g, b]: number[]) => {
        const channel = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
        return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
      };
      // The readout's box: the nearest ancestor with a background of its own.
      let box: Element | null = el;
      while (box && (rgba(getComputedStyle(box).backgroundColor)[3] ?? 1) === 0) {
        box = box.parentElement;
      }
      if (!box) {
        return null;
      }
      const background = luminance(rgba(getComputedStyle(box).backgroundColor));
      const texts = Array.from(box.querySelectorAll('*')).filter(
        (e) => e.children.length === 0 && (e.textContent ?? '').trim() !== ''
      );
      const contrasts = texts.map((e) => {
        const text = luminance(rgba(getComputedStyle(e).color));
        return (Math.max(text, background) + 0.05) / (Math.min(text, background) + 0.05);
      });
      return {
        inLinkTooltip: box.closest('[data-testid="weathermap-link-tooltip"]') !== null,
        background,
        texts: texts.length,
        worst: Math.min(...contrasts),
      };
    });
    expect(readout).not.toBeNull();
    // The readout's own box, light in the light theme, with its time and its
    // two series.
    expect(readout!.inLinkTooltip).toBe(false);
    expect(readout!.background).toBeGreaterThan(0.5);
    expect(readout!.texts).toBeGreaterThanOrEqual(3);
    // WCAG AA for text.
    expect(readout!.worst).toBeGreaterThanOrEqual(4.5);
  });
});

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

  // The chart is Grafana's time series panel (#450). Its own time axis cuts
  // the last label in half when a tick falls on the plot's right edge, as it
  // does whenever the range ends on the hour ("20:0"), so the tooltip draws
  // the time axis itself: a grid line over the plot and a label under it for
  // each tick. Where they are, in page px, with the tooltip's inner box.
  const timeAxis = (page: Page) =>
    page.getByTestId('weathermap-link-tooltip').evaluate((el) => {
      const row = el.querySelector('[data-testid="tooltip-graph-times"]')!;
      const labels = Array.from(row.children)
        .filter((label) => getComputedStyle(label).visibility === 'visible')
        .map((label) => {
          const range = document.createRange();
          range.selectNodeContents(label);
          const lines = Array.from(range.getClientRects());
          return { text: label.textContent, lines: lines.length, left: lines[0].left, right: lines[0].right };
        });
      const gridlines = Array.from(el.querySelectorAll('[data-testid="tooltip-graph-gridline"]')).map((line) => {
        const { left, width } = line.getBoundingClientRect();
        return left + width / 2;
      });
      const plot = el.querySelector('.u-over')!.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return {
        labels,
        gridlines,
        plot: { left: plot.left, right: plot.right },
        inner: {
          left: box.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft),
          right: box.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight),
        },
      };
    });

  // The labels the axis shows, each whole: on one line, inside the tooltip,
  // clear of the next, and centred on its grid line unless it was moved in
  // from the tooltip's edge to stay whole.
  const expectTimeAxisWhole = async (page: Page, expected: string[]) => {
    const tooltip = page.getByTestId('weathermap-link-tooltip');
    await expect(tooltip.getByTestId('tooltip-graph-gridline')).toHaveCount(expected.length);
    const axis = await timeAxis(page);
    expect(axis.labels.map((label) => label.text)).toEqual(expected);
    axis.labels.forEach((label, i) => {
      expect(label.lines, label.text!).toBe(1);
      expect(label.left, label.text!).toBeGreaterThanOrEqual(axis.inner.left - 0.5);
      expect(label.right, label.text!).toBeLessThanOrEqual(axis.inner.right + 0.5);
      if (i > 0) {
        expect(label.left - axis.labels[i - 1].right, label.text!).toBeGreaterThanOrEqual(4);
      }
      const line = axis.gridlines[i];
      expect(line, label.text!).toBeGreaterThanOrEqual(axis.plot.left - 1);
      expect(line, label.text!).toBeLessThanOrEqual(axis.plot.right + 1.5);
      const offCentre = Math.abs((label.left + label.right) / 2 - line);
      const movedIn = Math.abs(label.right - axis.inner.right) <= 1 || Math.abs(label.left - axis.inner.left) <= 1;
      expect(offCentre <= 1.5 || movedIn, `${label.text} is ${offCentre.toFixed(1)} px off its grid line`).toBe(true);
    });
    // The first and last ticks of these ranges are the plot's two edges.
    expect(Math.abs(axis.gridlines[0] - axis.plot.left)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(axis.gridlines[expected.length - 1] - axis.plot.right)).toBeLessThanOrEqual(1.5);
    const text = await textOutsideTooltip(tooltip);
    expect(text.outside, `link tooltip ${text.box}`).toEqual([]);
    expect(text.inPanel, `link tooltip ${text.box}`).toBe(true);
  };

  // The hour and minute of an instant in the zone the panel shows times in.
  const hourAndMinute = (page: Page, instant: number) =>
    page.evaluate(
      (ms) =>
        new Date(ms).toLocaleTimeString('en-GB', {
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          hour: '2-digit',
          minute: '2-digit',
        }),
      instant
    );
  // This fixture's range is an hour ending on the hour: ticks at its start,
  // its half and its end, the last one on the plot's right edge.
  const hourTicks = async (page: Page) => {
    const from = new Date(widthDashboard.time.from).getTime();
    const to = new Date(widthDashboard.time.to).getTime();
    return Promise.all([from, from + 30 * 60_000, to].map((tick) => hourAndMinute(page, tick)));
  };

  test("the graph's last time label is whole when the range ends on the hour", async ({ page, gotoDashboardPage }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await gotoDashboardPage({ uid: widthDashboard.uid });
    await tooltipBoxAt(page, 0.5);
    await expectTimeAxisWhole(page, await hourTicks(page));
  });

  // The same near the panel's right edge, where the tooltip flips to the
  // cursor's left and has the least room (#631).
  test("the graph's time labels are whole in a tooltip at the panel's right edge", async ({
    page,
    gotoDashboardPage,
  }) => {
    await page.setViewportSize({ width: 600, height: 900 });
    await gotoDashboardPage({ uid: widthDashboard.uid });
    await tooltipBoxAt(page, 0.95);
    await expectTimeAxisWhole(page, await hourTicks(page));
  });

  test.describe('in UTC', () => {
    test.use({ timezoneId: 'UTC' });

    // Two days ending at midnight: a tick at each midnight, written as its
    // date. On Grafana's own axis the last of these was "01/01 00:00" drawn
    // in the room for "01/01".
    test("the graph's last time label is whole when the ticks are dates", async ({ page, gotoDashboardPage }) => {
      await page.setViewportSize({ width: 1600, height: 900 });
      const range = { from: String(Date.UTC(2025, 11, 30)), to: String(Date.UTC(2026, 0, 1)) };
      await gotoDashboardPage({ uid: widthDashboard.uid, queryParams: new URLSearchParams(range) });
      await tooltipBoxAt(page, 0.5);
      await expectTimeAxisWhole(page, ['12/30', '12/31', '01/01']);
    });
  });
});
