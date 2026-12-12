import { test, expect } from './support';
import { Page } from '@playwright/test';

// E2E for link types (#268): picking a type in the link editor changes the
// live map (a Fiber link is dashed and marked F, a Power link runs one way
// and is marked P), and the type survives a dashboard save and reload, saved
// as the type alone: none of its defaults is written into the link.

const setupPanel = async (panelEditPage: { setVisualization: (n: string) => Promise<void> }, page: Page) => {
  const changeViz = page.getByRole('button', { name: /Change visualization/i });
  const hasButton = await changeViz
    .waitFor({ state: 'visible', timeout: 5000 })
    .then(() => true)
    .catch(() => false);
  if (hasButton) {
    await changeViz.click({ timeout: 5000 });
    await page.getByText('Network Weathermap NG', { exact: true }).first().click();
  } else {
    await panelEditPage.setVisualization('Network Weathermap NG');
  }
};

// The starter link is short: its value labels, arrowheads and node boxes
// leave room for a type marker only by a pixel or two, and with Firefox's
// wider text there is none, so the map (rightly) goes without the marker.
// Moving Node B further out gives the marker room in every browser.
const lengthenStarterLink = async (page: Page) => {
  const picker = page.locator('#nwm-node-picker');
  await picker.click({ force: true });
  await picker.press('ArrowDown');
  // Grafana 11.0 labels its options "Select option"; later versions use role="option".
  await page
    .locator('[role="option"], [aria-label="Select option"]')
    .filter({ hasText: /^Node B$/ })
    .first()
    .click();
  const x = page.getByPlaceholder('Position X').first();
  await expect(x).toBeVisible();
  await x.fill(String(Number(await x.inputValue()) + 200));
};

// The new map's starter link, opened in the link editor.
const openFirstLink = async (page: Page) => {
  const picker = page.locator('#nwm-link-picker');
  await picker.click({ force: true });
  await picker.press('ArrowDown');
  await picker.press('Enter');
};

const chooseType = async (page: Page, name: string) => {
  const select = page.locator('#nwm-link-type-0');
  await select.scrollIntoViewIfNeeded();
  await select.click({ force: true });
  await select.fill(name);
  await select.press('Enter');
};

test.describe('Link types', () => {
  test('a type changes the map and survives save and reload, saved as the type alone', async ({
    panelEditPage,
    page,
  }, testInfo) => {
    test.slow();
    await setupPanel(panelEditPage, page);
    const panel = panelEditPage.panel.locator;
    const halves = panel.locator('g[data-testid="link"] polyline');
    const marker = panel.getByTestId('link-type-marker');
    await expect(halves).toHaveCount(2);
    await expect(halves.first()).not.toHaveAttribute('stroke-dasharray', /./);
    await expect(marker).toHaveCount(0);

    await lengthenStarterLink(page);
    await openFirstLink(page);
    await chooseType(page, 'Fiber');
    await expect(halves.first()).toHaveAttribute('stroke-dasharray', /^\d+(\.\d+)? \d+(\.\d+)?$/);
    await expect(marker).toHaveCount(1);
    await expect(marker).toHaveAttribute('data-link-type', 'fiber');
    await expect(marker.locator('text')).toHaveText('F');

    await chooseType(page, 'Power');
    // One way A -> Z by the type's default: one line half, one value label.
    await expect(halves).toHaveCount(1);
    await expect(marker.locator('text')).toHaveText('P');

    // Leave panel edit and save from the dashboard toolbar, as the polyline
    // save-and-reload test does (the flow that holds across 11.x to 13.x).
    const backBtn = page.getByRole('button', { name: /^back( to dashboard)?$/i }).first();
    if (await backBtn.isVisible().catch(() => false)) {
      await backBtn.click();
    } else {
      await page
        .getByRole('button', { name: /^apply$/i })
        .first()
        .click();
    }
    await page
      .getByRole('button', { name: /save dashboard|^save$/i })
      .first()
      .click();
    const drawer = page.getByRole('dialog').last();
    const title = drawer.getByRole('textbox', { name: /title/i }).first();
    const hasTitle = await title
      .waitFor({ state: 'visible', timeout: 10000 })
      .then(() => true)
      .catch(() => false);
    if (hasTitle) {
      await title.fill(`Link types e2e ${Date.now()}-${testInfo.retry}`);
    }
    const saved = page.waitForResponse(
      (r) =>
        ['POST', 'PUT'].includes(r.request().method()) &&
        /\/api\/dashboards\/db|\/apis\/dashboard\.grafana\.app\//.test(r.url()) &&
        r.ok(),
      { timeout: 30000 }
    );
    await drawer
      .getByRole('button', { name: /^(save|save dashboard( button)?)$/i })
      .first()
      .click();
    const body = await (await saved).json();
    const uid: string | undefined = body.uid ?? body.metadata?.name;
    expect(uid, 'the save response names the stored dashboard').toBeTruthy();

    // The stored link holds the type, and none of the defaults it lends.
    const stored = await (await page.request.get(`/api/dashboards/uid/${uid}`)).json();
    const link = stored.dashboard.panels[0].options.weathermap.links[0];
    expect(link.type).toBe('power');
    expect(link).not.toHaveProperty('singleDirection');
    expect(link).not.toHaveProperty('lineStyle');
    expect(link).not.toHaveProperty('valueLabels');

    // Reloaded in a new tab (see the polyline test for why not this tab).
    const reloaded = await page.context().newPage();
    await reloaded.goto(`/d/${uid}`, { waitUntil: 'networkidle' });
    const map = reloaded.locator('svg[id^="nw-"]');
    await expect(map).toBeVisible({ timeout: 20000 });
    await expect(map.locator('g[data-testid="link"] polyline')).toHaveCount(1);
    await expect(map.getByTestId('link-type-marker').locator('text')).toHaveText('P');
    // Its accessible name says the type.
    await expect(reloaded.locator('[data-a11y-target^="link:"]').first()).toHaveAttribute('aria-label', /, type Power/);
  });
});
