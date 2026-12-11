import { test, expect } from '@grafana/plugin-e2e';
import { CDPSession, devices, Locator, Page } from '@playwright/test';
import dashboard from './fixtures/touch-dashboard.json';

// Touch pan and pinch zoom on phones (#573), with View Mode Zoom & Pan on.
//
// The fixture has the same map twice: the first panel with the option on, the
// second with it off, then a text panel so the page has room to scroll.
// tests/global-setup.ts provisions it once per run.
//
// Real touch input needs Chromium: CDP's Input.dispatchTouchEvent goes through
// the browser's own input handling, so touch-action and page scrolling and
// zooming apply as they do on a phone. Playwright's WebKit can tap but can't
// drag or pinch, and Firefox has no mobile emulation, so there those checks
// are skipped and jsdom's unit tests (src/components/useTouchZoomPan.test.tsx)
// cover the gesture rules.

type Point = { x: number; y: number };

const maps = (page: Page) => page.locator('svg[id^="nw-"]');
const nodeLabel = (map: Locator) => map.getByText('Node A', { exact: true });

const box = async (locator: Locator) => {
  const b = await locator.boundingBox();
  if (!b) {
    throw new Error('not rendered');
  }
  return b;
};
const centre = async (locator: Locator): Promise<Point> => {
  const b = await box(locator);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

// Where the map is on screen, and where its Node A label is inside it, read
// in one go so a page still scrolling can't move one between the two reads.
const snapshot = (map: Locator) =>
  map.evaluate((svg) => {
    const label = Array.from(svg.querySelectorAll('text')).find((t) => t.textContent === 'Node A')!;
    const s = svg.getBoundingClientRect();
    const n = label.getBoundingClientRect();
    return {
      map: { x: s.x, y: s.y, width: s.width, height: s.height },
      // The label's centre, relative to the map's top-left corner.
      node: { x: n.x + n.width / 2 - s.x, y: n.y + n.height / 2 - s.y },
      labelWidth: n.width,
    };
  });

// Moves fingers in a few steps, as a hand does, so the page sees touchmoves.
const touch = (cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', points: Point[]) =>
  cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: points.map((p, id) => ({ x: p.x, y: p.y, id })),
  });
const glide = async (cdp: CDPSession, from: Point[], to: Point[], steps = 8) => {
  await touch(cdp, 'touchStart', from);
  for (let i = 1; i <= steps; i++) {
    await touch(
      cdp,
      'touchMove',
      from.map((p, n) => ({ x: p.x + ((to[n].x - p.x) * i) / steps, y: p.y + ((to[n].y - p.y) * i) / steps }))
    );
  }
  await touch(cdp, 'touchEnd', []);
};

const pageZoom = (page: Page) => page.evaluate(() => window.visualViewport?.scale ?? 1);

// A drag can leave the page scrolling on for a moment (a fling). Wait for the
// map to stop moving before measuring.
const settled = async (map: Locator) => {
  let last = await snapshot(map);
  await expect
    .poll(async () => {
      const now = await snapshot(map);
      const still = Math.abs(now.map.y - last.map.y) < 0.5 && Math.abs(now.map.x - last.map.x) < 0.5;
      last = now;
      return still;
    })
    .toBe(true);
  return last;
};

const phones = [
  ['Pixel 7', devices['Pixel 7']],
  ['iPhone 15', devices['iPhone 15']],
] as const;

for (const [phone, profile] of phones) {
  // A device's browser can't be chosen per describe; the project's browser
  // runs it at the phone's size, with touch.
  const { defaultBrowserType, ...device } = profile;

  test.describe(`${phone} (#573)`, () => {
    test.use(device);
    test.skip(({ browserName }) => browserName === 'firefox', 'Firefox has no mobile emulation');

    test.beforeEach(async ({ gotoDashboardPage, page }) => {
      await gotoDashboardPage({ uid: dashboard.uid });
      await expect(nodeLabel(maps(page).first())).toBeVisible({ timeout: 20000 });
    });

    test('one finger pans the map, not the page', async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'touch drags need CDP');
      const cdp = await page.context().newCDPSession(page);
      const map = maps(page).first();
      const before = await snapshot(map);

      const start = { x: before.map.x + before.map.width / 2, y: before.map.y + before.map.height / 2 };
      await glide(cdp, [start], [{ x: start.x - 60, y: start.y - 80 }]);

      const after = await settled(map);
      // The panel stayed where it was: the page didn't scroll.
      expect(after.map.y).toBeCloseTo(before.map.y, 0);
      // The map moved with the finger.
      expect(after.node.x - before.node.x).toBeCloseTo(-60, -1);
      expect(after.node.y - before.node.y).toBeCloseTo(-80, -1);
      expect(await pageZoom(page)).toBe(1);
    });

    test('a pinch zooms the map around the fingers, not the page', async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'pinches need CDP');
      const cdp = await page.context().newCDPSession(page);
      const map = maps(page).first();
      const before = await snapshot(map);

      // Spread two fingers from 60 to 180 px apart around the map's centre.
      const mid = { x: before.map.width / 2, y: before.map.height / 2 };
      const at = (dx: number) => ({ x: before.map.x + mid.x + dx, y: before.map.y + mid.y });
      await glide(cdp, [at(-30), at(30)], [at(-90), at(90)]);

      expect(await pageZoom(page)).toBe(1);
      const after = await settled(map);
      expect(after.map.y).toBeCloseTo(before.map.y, 0);
      // Three times as far apart: the map is drawn three times as large, and
      // what was under the fingers stays under them, so the node is three
      // times as far from their midpoint.
      expect(after.labelWidth / before.labelWidth).toBeGreaterThan(2.7);
      expect(after.labelWidth / before.labelWidth).toBeLessThan(3.3);
      expect(after.node.x - mid.x).toBeCloseTo(3 * (before.node.x - mid.x), -1);
      expect(after.node.y - mid.y).toBeCloseTo(3 * (before.node.y - mid.y), -1);
    });

    test('with the option off, a drag on the map scrolls the page as before', async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'touch drags need CDP');
      const cdp = await page.context().newCDPSession(page);
      const map = maps(page).nth(1);
      await map.scrollIntoViewIfNeeded();
      const before = await settled(map);

      const start = { x: before.map.x + before.map.width / 2, y: Math.max(before.map.y + 20, 120) };
      await glide(cdp, [start], [{ x: start.x, y: start.y - 80 }]);

      // The page scrolled the panel up, and the map inside it didn't pan.
      const after = await settled(map);
      expect(before.map.y - after.map.y).toBeGreaterThan(40);
      expect(after.node.x).toBeCloseTo(before.node.x, 0);
      expect(after.node.y).toBeCloseTo(before.node.y, 0);
    });

    test('a tap still opens the link tooltip', async ({ page }) => {
      const link = page.getByTestId('link').first().locator(':scope > *').first();
      const at = await centre(link);
      await page.touchscreen.tap(at.x, at.y);
      await expect(page.getByText(/^Usage - /).first()).toBeVisible();
    });

    test('the map claims touch only with the option on', async ({ page }) => {
      const touchAction = (map: Locator) => map.evaluate((el) => getComputedStyle(el).touchAction);
      expect(await touchAction(maps(page).first())).toBe('none');
      expect(await touchAction(maps(page).nth(1))).toBe('auto');
    });
  });
}
