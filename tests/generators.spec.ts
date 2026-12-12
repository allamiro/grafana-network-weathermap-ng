import { test, expect } from './support';
import { Page } from '@playwright/test';

// The node generators in a real Grafana: generated nodes are drawn on the map,
// and are saved and loaded back like any node (#267, #319).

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

// Leaves panel edit and saves the new dashboard; returns its uid. The same
// flow as the polyline save/reload test, which handles every supported
// Grafana's button names (see tests/polyline.spec.ts).
const saveDashboard = async (page: Page, title: string): Promise<string> => {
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
  const titleBox = drawer.getByRole('textbox', { name: /title/i }).first();
  if (
    await titleBox
      .waitFor({ state: 'visible', timeout: 10000 })
      .then(() => true)
      .catch(() => false)
  ) {
    await titleBox.fill(title);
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
  return uid!;
};

test.describe('Generate Port Grid (#267)', () => {
  test('generated ports are drawn, and saved and loaded back as plain nodes', async ({
    panelEditPage,
    page,
  }, testInfo) => {
    test.slow();
    await setupPanel(panelEditPage, page);
    const panel = panelEditPage.panel.locator;
    await expect(panel.getByText('Node A')).toBeVisible();

    await page.getByRole('button', { name: 'Generate Port Grid' }).click();
    const form = page.getByTestId('port-grid-form');
    // Four ports, small enough to fit a new map's view under Node A and Node B.
    await form.getByLabel('Ports', { exact: true }).fill('4');
    await form.getByLabel('Label pattern', { exact: false }).fill('P{n}');
    await form.getByLabel('Spacing across (px)').fill('40');
    await form.getByRole('button', { name: 'Generate 4 ports' }).click();
    await expect(form.getByRole('status')).toHaveText('Added 4 nodes, P1 to P4.');
    for (const label of ['P1', 'P2', 'P3', 'P4']) {
      await expect(panel.getByText(label, { exact: true })).toBeVisible();
    }

    const uid = await saveDashboard(page, `Port grid e2e ${Date.now()}-${testInfo.retry}`);
    // A new tab, as in the polyline test: the editor's tab is still loading
    // the saved route (#558).
    const reloaded = await page.context().newPage();
    await reloaded.goto(`/d/${uid}`, { waitUntil: 'networkidle' });
    const map = reloaded.locator('svg[id^="nw-"]');
    await expect(map).toBeVisible({ timeout: 20000 });
    for (const label of ['Node A', 'Node B', 'P1', 'P2', 'P3', 'P4']) {
      await expect(map.getByText(label, { exact: true })).toBeVisible();
    }
  });
});

test.describe('Generate Rack Elevation (#319)', () => {
  test('a generated rack is drawn by U, with its outline, and saved and loaded back', async ({
    panelEditPage,
    page,
  }, testInfo) => {
    test.slow();
    await setupPanel(panelEditPage, page);
    const panel = panelEditPage.panel.locator;
    await expect(panel.getByText('Node A')).toBeVisible();

    await page.getByRole('button', { name: 'Generate Rack Elevation' }).click();
    const form = page.getByTestId('rack-elevation-form');
    // A 3U rack that fits a new map's view, under Node A: two devices, one
    // with two ports.
    for (const name of ['Patch panel', 'Switch', 'Router', 'Server 1', 'Server 2', 'PDU-A']) {
      await form.getByRole('button', { name: `Remove ${name}` }).click();
    }
    for (let i = 0; i < 2; i++) {
      await form.getByRole('button', { name: 'Add device' }).click();
    }
    const set = (id: string, v: string) => form.locator(`#${id}`).fill(v);
    await set('nwm-rack-rackUnits', '3');
    await set('nwm-rack-uPx', '20');
    await set('nwm-rack-originX', '40');
    await set('nwm-rack-originY', '150');
    await set('nwm-rack-title', 'R-A1');
    await set('nwm-rack-devices-0-label', 'R-SRV');
    await set('nwm-rack-devices-0-u', '1');
    await set('nwm-rack-devices-1-label', 'R-SW');
    await set('nwm-rack-devices-1-u', '3');
    await set('nwm-rack-devices-1-ports', '2');
    await form.locator('#nwm-rack-devices-1-portLabel').fill('p{n}');
    await form.getByRole('button', { name: 'Generate rack (2 devices)' }).click();
    await expect(form.getByRole('status')).toContainText('Added R-A1: 2 devices, 2 ports');

    // Bottom-up: R-SW at U3 is drawn above R-SRV at U1.
    const sw = await panel.getByText('R-SW', { exact: true }).boundingBox();
    const srv = await panel.getByText('R-SRV', { exact: true }).boundingBox();
    expect(sw!.y).toBeLessThan(srv!.y);
    await expect(panel.getByText('p1', { exact: true })).toBeVisible();
    await expect(panel.getByText('R-A1')).toBeVisible();

    const uid = await saveDashboard(page, `Rack e2e ${Date.now()}-${testInfo.retry}`);
    const reloaded = await page.context().newPage();
    await reloaded.goto(`/d/${uid}`, { waitUntil: 'networkidle' });
    const map = reloaded.locator('svg[id^="nw-"]');
    await expect(map).toBeVisible({ timeout: 20000 });
    for (const label of ['Node A', 'R-SW', 'R-SRV', 'p1', 'p2', 'R-A1']) {
      await expect(map.getByText(label, { exact: true })).toBeVisible();
    }
  });
});
