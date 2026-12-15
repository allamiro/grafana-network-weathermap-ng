import { test, expect } from './support';
import { Locator, Page } from '@playwright/test';
import dashboard from './fixtures/node-drag-dashboard';

// A node drag in the panel editor, held across a data refresh (#722). The
// refresh used to build the nodes again from the saved positions while the
// button was still down: the node jumped back to where it was saved, the next
// move carried on from there, and the drop saved that spot. tests/global-setup.ts
// provisions the fixture.
//
// The moves go out with no pause between them, faster than the panel draws.
// Those were lost too, and the node hardly moved.

type Point = { x: number; y: number };

const nodeA = (page: Page) => page.locator('svg[id^="nw-"]').first().getByText('Node A', { exact: true });

const centre = async (locator: Locator): Promise<Point> => {
  const b = await locator.boundingBox();
  if (!b) {
    throw new Error('not rendered');
  }
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

// How far the label's centre is from a point, on the larger axis.
const distance = async (locator: Locator, p: Point) => {
  const c = await centre(locator);
  return Math.max(Math.abs(c.x - p.x), Math.abs(c.y - p.y));
};

const expectUnder = (locator: Locator, p: Point, message: string) =>
  expect.poll(() => distance(locator, p), { message, timeout: 3000 }).toBeLessThan(6);

test('a node dragged across a data refresh stays under the pointer, and the drop saves it there', async ({
  gotoPanelEditPage,
  selectors,
  page,
}) => {
  const panelEditPage = await gotoPanelEditPage({ dashboard: { uid: dashboard.uid }, id: '1' });
  const node = nodeA(page);
  await expect(node).toBeVisible();

  const start = await centre(node);
  const held = { x: start.x + 90, y: start.y + 50 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(start.x + ((held.x - start.x) * i) / 12, start.y + ((held.y - start.y) * i) / 12);
  }
  await expectUnder(node, held, 'the node follows the pointer');

  // Refresh the panel's data with the button still down. The editor's
  // Refresh button gets a click event, not a mouse click, so the drag goes
  // on. (Auto-refresh can't be used: Grafana 11.0's panel editor pauses it.)
  const refresh = panelEditPage.getByGrafanaSelector(selectors.components.RefreshPicker.runButtonV2, {
    root: panelEditPage.getByGrafanaSelector(selectors.components.PanelEditor.General.content),
  });
  const refreshed = page.waitForResponse((r) => r.url().includes('/api/ds/query'));
  await refresh.dispatchEvent('click');
  await refreshed;
  await page.waitForTimeout(500);
  await expectUnder(node, held, 'a data refresh leaves the node under the pointer');

  const dropped = { x: held.x + 30, y: held.y };
  await page.mouse.move(dropped.x, dropped.y);
  await expectUnder(node, dropped, 'the next move carries on from the pointer');
  await page.mouse.up();

  // After the drop the node is drawn from the saved options.
  await page.waitForTimeout(500);
  await expectUnder(node, dropped, 'the drop saves the node where it was let go');
});
