import { test, expect } from './support';
import { Locator, Page } from '@playwright/test';
import dashboard from './fixtures/sliders-dashboard.json';

// Every slider's number box in the editor shows its longest value whole
// (#543). Grafana gives the box 60 px but lets it shrink with the track, and
// in the options pane it shrank until Scale Height 220 read "22(" and even
// two digits were cut. The unit suite checks the style rules
// (src/forms/sliderNumberBox.test.tsx); this measures the rendered boxes.
//
// The fixture map shows every slider: Node A has an icon section, the link
// has a waypoint (Corner Radius), and the grid, flow animation, dynamic stroke
// and status legend are on.

// 35 with Minimum Label Size (#545).
const SLIDERS = 35;

// Text spare in each box beyond its value: the box leaves 4 px for digits
// wider than 0 and the caret, so a box with less than this left is too tight.
const SPARE_PX = 2;

// Choose an option in one of the editor's pickers, then wait for the form it
// opens. The option is clicked once it is on screen: pressing Enter before
// the menu had rendered sometimes chose nothing on Grafana 11.
const pick = async (page: Page, id: string, option: RegExp, opens: Locator) => {
  const picker = page.locator(id);
  await picker.click({ force: true });
  await picker.press('ArrowDown');
  // Grafana 11.0 labels its options "Select option"; later versions use role="option".
  await page.locator('[role="option"], [aria-label="Select option"]').filter({ hasText: option }).first().click();
  await expect(opens).toBeVisible();
};

type Measure = { value: string; text: number; room: number };

// Types a value into the box and measures the text against the room inside
// the input: its border box minus border and padding.
const measure = async (input: Locator, value: string): Promise<Measure> => {
  await input.fill(value);
  return input.evaluate((el: HTMLInputElement) => {
    const cs = getComputedStyle(el);
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const px = (v: string) => parseFloat(v) || 0;
    const room =
      el.getBoundingClientRect().width -
      px(cs.borderLeftWidth) -
      px(cs.borderRightWidth) -
      px(cs.paddingLeft) -
      px(cs.paddingRight);
    return { value: el.value, text: ctx.measureText(el.value).width, room };
  });
};

for (const width of [1440, 1728]) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    // tests/global-setup.ts provisions the fixture dashboard once per run.
    test('every slider number box shows its longest value whole (#543)', async ({ gotoPanelEditPage, page }) => {
      // About 270 browser round trips, eight per slider. Firefox takes about
      // 1.5 s a slider, so the loop alone ran 52 s of the 60 s budget (#558).
      test.slow();
      await gotoPanelEditPage({ dashboard: { uid: dashboard.uid }, id: '1' });
      await pick(page, '#nwm-node-picker', /^Node A$/, page.getByRole('button', { name: 'Icon', exact: true }));
      await pick(page, '#nwm-link-picker', /^Node A <> Node B$/, page.getByText('A Side Options', { exact: true }));
      for (const section of ['Icon', 'Padding', 'Stroke and Arrow']) {
        await page.getByRole('button', { name: section, exact: true }).click();
      }

      const tracks = page.locator('.rc-slider');
      // Every slider is on screen, so none is skipped.
      await expect(tracks).toHaveCount(SLIDERS);

      const clipped: string[] = [];
      for (let i = 0; i < SLIDERS; i++) {
        const track = tracks.nth(i);
        const handle = track.getByRole('slider');
        const min = (await handle.getAttribute('aria-valuemin'))!;
        const max = (await handle.getAttribute('aria-valuemax'))!;
        const label = await track.evaluate(
          (el) => el.closest('label + div')?.previousElementSibling?.textContent?.trim() ?? '?'
        );
        // Grafana's number box is the element right after the track.
        const input = track.locator('xpath=following-sibling::div[1]//input');
        await input.scrollIntoViewIfNeeded();
        // Both ends: the minimum can be the longer one (-50, 0.5).
        for (const value of [min, max]) {
          const m = await measure(input, value);
          if (m.value !== value || m.text + SPARE_PX > m.room) {
            clipped.push(`${label} ${value}: ${m.text.toFixed(1)} px of text in ${m.room.toFixed(1)} px`);
          }
        }
      }
      expect(clipped).toEqual([]);
    });
  });
}

// Every slider handle is named after its field, so a screen reader can tell
// the 34 apart. Grafana 12.4 and later call an unnamed handle "Use arrow keys
// to change the value", every one alike; the unit suite runs Grafana 11.6's
// Slider, which has no such default, so this reads the names the running
// Grafana gives.
test('every slider handle is named after its field', async ({ gotoPanelEditPage, page }) => {
  await gotoPanelEditPage({ dashboard: { uid: dashboard.uid }, id: '1' });
  await pick(page, '#nwm-node-picker', /^Node A$/, page.getByRole('button', { name: 'Icon', exact: true }));
  await pick(page, '#nwm-link-picker', /^Node A <> Node B$/, page.getByText('A Side Options', { exact: true }));
  for (const section of ['Icon', 'Padding', 'Stroke and Arrow']) {
    await page.getByRole('button', { name: section, exact: true }).click();
  }

  const tracks = page.locator('.rc-slider');
  await expect(tracks).toHaveCount(SLIDERS);

  const wrong: string[] = [];
  for (let i = 0; i < SLIDERS; i++) {
    const track = tracks.nth(i);
    const label = await track.evaluate(
      (el) => el.closest('label + div')?.previousElementSibling?.textContent?.trim() ?? '?'
    );
    const name = (await track.getByRole('slider').getAttribute('aria-label')) ?? '';
    // The name holds the visible label; it may add the section where the
    // label alone repeats ("Icon Padding Horizontal").
    if (!name.includes(label)) {
      wrong.push(`${label}: named "${name}"`);
      continue;
    }
    // Exactly one handle answers to the name.
    await expect(page.getByRole('slider', { name, exact: true })).toHaveCount(1);
  }
  expect(wrong).toEqual([]);
});
