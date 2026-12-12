import { test, expect } from './support';
import { Page } from '@playwright/test';

// Baseline E2E for the core panel interactions (#38). A fresh panel
// initializes with two nodes (Node A, Node B) joined by one link and a
// five-step color scale; nodes added through the editor are named 'Node 3',
// 'Node 4', …

// No datasource needed: the baseline tests only exercise the editor and the
// rendered map, and a fresh panel initializes its own default weathermap.
// The viz picker toggle differs across Grafana versions: 11.x/12.4 render a
// "Change visualization" button (which plugin-e2e's selector map misses),
// while newer versions match plugin-e2e's own setVisualization flow. Try the
// button briefly, then fall back to the library.
const setupPanel = async (panelEditPage: { setVisualization: (n: string) => Promise<void> }, page: Page) => {
  // Pre-check which picker UI is present instead of catching: a failure
  // inside either path must surface, not silently fall through.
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

test.describe('Network Weathermap Panel', () => {
  test('should display panel without errors', async ({ panelEditPage, page }) => {
    await setupPanel(panelEditPage, page);
    await expect(panelEditPage.panel.locator).toBeVisible();
    // The default map renders both initial nodes.
    await expect(panelEditPage.panel.locator.getByText('Node A')).toBeVisible();
    await expect(panelEditPage.panel.locator.getByText('Node B')).toBeVisible();
  });

  test('can add a node via the editor', async ({ panelEditPage, page }) => {
    await setupPanel(panelEditPage, page);
    await expect(panelEditPage.panel.locator.getByText('Node A')).toBeVisible();

    await page.getByRole('button', { name: 'Add Node' }).click();

    // The new node appears on the map with the next default name.
    await expect(panelEditPage.panel.locator.getByText('Node 3')).toBeVisible();
  });

  test('can add a link between two nodes', async ({ panelEditPage, page }) => {
    await setupPanel(panelEditPage, page);
    // The default map already renders one link between Node A and Node B.
    await expect(panelEditPage.panel.locator.getByTestId('link')).toHaveCount(1);

    // With no node selected, Add Link joins the last node to the next one
    // (Node B to Node A, wrapping round) and opens the new link's editor.
    await page.getByRole('button', { name: 'Add Link' }).click();
    await expect(page.getByText('Node B <> Node A')).toBeVisible();

    // The second link between the two nodes is drawn on the map.
    await expect(panelEditPage.panel.locator.getByTestId('link')).toHaveCount(2);

    // Rewiring a side through the editor still works: point the new link's
    // A side at Node A, which makes a self-link, and self-links are not drawn.
    const aSide = page.locator('#nwm-link-side-A');
    await aSide.fill('Node A');
    await aSide.press('Enter');
    await expect(panelEditPage.panel.locator.getByTestId('link')).toHaveCount(1);
  });

  test('traffic animation is off by default and can be enabled (#273)', async ({ panelEditPage, page }) => {
    // Only fail on errors that signal a render/animation crash — dev-mode
    // Grafana and unsigned-plugin warnings produce unrelated console noise.
    const renderErrors: string[] = [];
    page.on('console', (msg) => {
      if (
        msg.type() === 'error' &&
        /weathermap|animateMotion|Cannot read|is not a function|Maximum update depth/i.test(msg.text())
      ) {
        renderErrors.push(msg.text());
      }
    });

    await setupPanel(panelEditPage, page);
    // Wait for the editor/panel to settle before asserting map content.
    await expect(panelEditPage.panel.locator).toBeVisible();
    await expect(panelEditPage.panel.locator.getByText('Node A')).toBeVisible();

    // Off by default: no animation legend and no animated dots on a fresh panel.
    await expect(panelEditPage.panel.locator.getByTestId('animation-legend')).toHaveCount(0);
    await expect(panelEditPage.panel.locator.getByTestId('link-anim-dot')).toHaveCount(0);

    // Flip the panel-level master switch. Target it by its own stable
    // data-testid (label/id association is inconsistent across Grafana
    // versions). Grafana's InlineSwitch hides the real <input> behind a styled
    // label — a 0-sized, off-viewport element that even a forced click refuses
    // on some Grafana versions — so dispatch the click event directly, which
    // toggles the checkbox and fires React's onChange regardless of layout.
    const toggle = page.getByTestId('nwm-animation-enabled');
    await toggle.dispatchEvent('click');
    await expect(toggle).toBeChecked();

    // We're in the panel editor, and "Pause In Edit Mode" defaults on — so
    // even with animation enabled, the render is paused: no dots and (per the
    // legend/paused parity) no legend. This exercises the enable path and the
    // edit-mode pause end-to-end in a real browser, and asserts the map itself
    // still renders (an error boundary would drop it).
    await expect(panelEditPage.panel.locator.getByText('Node A')).toBeVisible();
    await expect(panelEditPage.panel.locator.getByTestId('link-anim-dot')).toHaveCount(0);
    await expect(panelEditPage.panel.locator.getByTestId('animation-legend')).toHaveCount(0);

    // Reduced-motion preference must not crash the panel either.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(panelEditPage.panel.locator.getByText('Node A')).toBeVisible();

    expect(renderErrors).toEqual([]);
  });

  test('color scale updates when a threshold is changed', async ({ panelEditPage, page }) => {
    await setupPanel(panelEditPage, page);

    // A new map starts with the five-step scale; the in-panel legend shows
    // its first band. In an editor preview narrower than the map's 600 px
    // (Grafana 13 at this viewport) the legend is the compact bar (#545),
    // which writes each band's range as screen-reader text, so look inside
    // the legend rather than for one matching element.
    const legend = panelEditPage.panel.locator.getByTestId('color-scale');
    await expect(legend).toBeVisible();
    await expect(legend).toContainText('0% - 40%');

    // Change the second threshold (40%); the legend follows on commit
    // (blur). Locate by the stable element id — the aria-label embeds the
    // current percent and changes while typing.
    const threshold = page.locator('#nwm-scale-threshold-1');
    await threshold.fill('42');
    await threshold.blur();
    await expect(legend).toContainText('0% - 42%');
    await expect(legend).not.toContainText('0% - 40%');
  });
});
