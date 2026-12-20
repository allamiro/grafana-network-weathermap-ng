import { test, expect } from './support';
import { Locator, Page } from '@playwright/test';
import dashboard from './fixtures/timeline-dashboard';

// The Timeline Slider's handle is a 14 px dot. An invisible square centred on
// it takes the pointer for it (#722): 24 px for a mouse, 44 px for a finger,
// clear of the time label and the Latest button beside the track. For a
// finger the Latest button is 44 px tall, and on a phone the time label has a
// line of its own, so the track has most of the bar. The unit suite checks
// the style rules (src/WeathermapPanel.timelineSpace.test.tsx); this measures
// them in Grafana. tests/global-setup.ts provisions the fixture once per run.

const centreOf = async (locator: Locator) => {
  const b = (await locator.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

// What a press at (x, y) lands on.
const at = (page: Page, x: number, y: number) =>
  page.evaluate(
    ([px, py]) => {
      const el = document.elementFromPoint(px, py);
      const bar = document.querySelector('[data-testid="weathermap-timeline"]')!;
      if (!el || !bar.contains(el)) {
        return 'outside the bar';
      }
      if (el.closest('[role="slider"]')) {
        return 'handle';
      }
      if (el.closest('button')) {
        return 'button';
      }
      if (el.closest('.rc-slider')) {
        return 'track';
      }
      return el.closest('[data-testid="weathermap-timeline"] > span') ? 'label' : 'bar';
    },
    [x, y]
  );

for (const { pointer, hasTouch, half } of [
  { pointer: 'a mouse', hasTouch: false, half: 12 },
  { pointer: 'a finger', hasTouch: true, half: 22 },
]) {
  test.describe(`with ${pointer}`, () => {
    test.use({ viewport: { width: 1440, height: 900 }, hasTouch });
    // As in touch.spec.ts: no touch screen emulation in Firefox.
    test.skip(({ browserName }) => hasTouch && browserName === 'firefox', 'Firefox has no touch emulation');

    test('the handle takes the pointer in a square around it, clear of the label and Latest', async ({
      gotoDashboardPage,
      page,
    }) => {
      await gotoDashboardPage({ uid: dashboard.uid });
      const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
      test.skip(coarse !== hasTouch, 'this browser does not emulate a touch screen');
      const bar = page.getByTestId('weathermap-timeline');
      const handle = bar.getByRole('slider');
      await expect(handle).toHaveAttribute('aria-valuenow', '500');

      // 2 px inside the square on each side of the handle's centre, and 2 px
      // past it, where the track is again.
      const end = await centreOf(handle);
      for (const [dx, dy] of [
        [half - 2, 0],
        [2 - half, 0],
        [0, half - 2],
        [0, 2 - half],
      ]) {
        expect(await at(page, end.x + dx, end.y + dy), `${dx}, ${dy}`).toBe('handle');
      }
      expect(await at(page, end.x - half - 2, end.y)).toBe('track');
      // Latest is its own, right up to its edge, level with the handle.
      const button = (await bar.getByRole('button').boundingBox())!;
      expect(await at(page, button.x + 1, end.y)).toBe('button');

      // At the start of the track, so is the time label.
      await handle.focus();
      await page.keyboard.press('Home');
      await expect(handle).toHaveAttribute('aria-valuenow', '0');
      const start = await centreOf(handle);
      expect(await at(page, start.x - (half - 2), start.y)).toBe('handle');
      const label = (await bar.locator(':scope > span').first().boundingBox())!;
      expect(await at(page, label.x + label.width - 1, start.y)).toBe('label');
      // On a wide panel the label is beside the track, on one line.
      expect(Math.abs(label.y + label.height / 2 - start.y)).toBeLessThanOrEqual(2);
    });
  });
}

test.describe('with a mouse', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('a press in the square grabs the handle; one elsewhere on the track jumps there', async ({
    gotoDashboardPage,
    page,
  }) => {
    await gotoDashboardPage({ uid: dashboard.uid });
    const bar = page.getByTestId('weathermap-timeline');
    const handle = bar.getByRole('slider');
    await expect(handle).toHaveAttribute('aria-valuenow', '500');
    const end = await centreOf(handle);
    // 10 px left of the dot, inside the square: the handle stays where it is.
    await page.mouse.click(end.x - 10, end.y);
    await expect(handle).toHaveAttribute('aria-valuenow', '500');
    // A quarter of the way along the rail: the handle jumps there.
    const rail = (await bar.locator('.rc-slider-rail').boundingBox())!;
    await page.mouse.click(rail.x + rail.width / 4, end.y);
    await expect.poll(async () => Number(await handle.getAttribute('aria-valuenow'))).toBeGreaterThanOrEqual(123);
    expect(Number(await handle.getAttribute('aria-valuenow'))).toBeLessThanOrEqual(127);
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test.skip(({ browserName }) => browserName === 'firefox', 'Firefox has no touch emulation');

  test('the time label has a line of its own, the track most of the bar, and Latest takes a finger', async ({
    gotoDashboardPage,
    page,
  }) => {
    await gotoDashboardPage({ uid: dashboard.uid });
    const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
    test.skip(!coarse, 'this browser does not emulate a touch screen');
    const bar = page.getByTestId('weathermap-timeline');
    const handle = bar.getByRole('slider');
    await expect(handle).toHaveAttribute('aria-valuenow', '500');
    await bar.scrollIntoViewIfNeeded();

    // Latest in range, and a time picked: the label is above the track,
    // which has at least 60% of the bar.
    for (const scrubbed of [false, true]) {
      if (scrubbed) {
        await handle.focus();
        await page.keyboard.press('Home');
        await expect(handle).toHaveAttribute('aria-valuenow', '0');
      }
      const box = (await bar.boundingBox())!;
      const track = (await bar.getByTestId('weathermap-timeline-track').boundingBox())!;
      const label = (await bar.locator(':scope > span').first().boundingBox())!;
      expect(track.width / box.width, `scrubbed: ${scrubbed}`).toBeGreaterThanOrEqual(0.6);
      expect(label.y + label.height, `scrubbed: ${scrubbed}`).toBeLessThanOrEqual(track.y + 1);
    }

    // Latest is a 44 px target itself, inside the bar, and takes a press
    // 20 px above and below its middle.
    const box = (await bar.boundingBox())!;
    const button = (await bar.getByRole('button').boundingBox())!;
    expect(button.height).toBeGreaterThanOrEqual(44);
    expect(button.width).toBeGreaterThanOrEqual(44);
    expect(button.y).toBeGreaterThanOrEqual(box.y);
    expect(button.y + button.height).toBeLessThanOrEqual(box.y + box.height);
    const middle = button.y + button.height / 2;
    for (const dy of [-20, 0, 20]) {
      expect(await at(page, button.x + button.width / 2, middle + dy), `${dy}`).toBe('button');
    }
    // The handle's square stays clear of it at the track's end.
    await handle.focus();
    await page.keyboard.press('End');
    await expect(handle).toHaveAttribute('aria-valuenow', '500');
    const end = await centreOf(handle);
    expect(await at(page, end.x + 20, end.y)).toBe('handle');
    expect(await at(page, button.x + 1, end.y)).toBe('button');
  });
});
