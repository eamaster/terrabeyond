import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const VIEWPORTS = [
  { width: 320, height: 568 },
  { width: 360, height: 800 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1366, height: 768 },
  { width: 1366, height: 620 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
];

const SCREENSHOT_DIR = path.resolve(process.cwd(), 'docs/screenshots');

test.describe('Core Workflows, Responsive Viewports, Accessibility & Visual Evidence', () => {
  test('verifies Observe, Discover, Explore, Research workflows, themes, and captures screenshots', async ({
    page,
  }) => {
    await fs.mkdir(SCREENSHOT_DIR, { recursive: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'networkidle' });

    // Wait for 3D canvas and overview textures to settle
    await expect(page.locator('canvas')).toBeVisible();
    await page.waitForTimeout(1100);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'desktop-3d-observatory.png') });
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'dark-theme.png') });

    // Planet focus mode (Saturn)
    await page.getByTestId('select-body-saturn').click();
    await page.getByRole('button', { name: /Planet Focus/i }).click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'planet-focus-mode.png') });

    // Light theme toggle
    await page.getByTestId('theme-toggle-button').click();
    await expect(page.locator('html')).not.toHaveClass(/dark/);
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'light-theme.png') });
    await page.getByTestId('theme-toggle-button').click();

    // Discover workflow
    await page.getByTestId('nav-discover').click();
    await expect(page.getByTestId('nbo-recommendation-card')).toBeVisible();
    await expect(page.getByTestId('discover-openlayers-map')).toBeVisible();
    await expect(page.getByTestId('synthetic-demo-badge')).toBeVisible();
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'scientific-discovery-workflow.png') });

    // Explore workflow
    await page.getByTestId('nav-explore').click();
    await expect(page.getByTestId('mission-lambert-summary')).toBeVisible();
    await expect(page.getByTestId('mission-evidence-graph')).toBeVisible();
    await expect(page.getByTestId('explore-observational-context')).toBeVisible();
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'interplanetary-trajectory.png') });

    // Research workflow + IndexedDB note persistence + exports
    await page.getByTestId('nav-research').click();
    await expect(page.getByTestId('research-dataset-search')).toBeVisible();
    await page.getByLabel('Research note title').fill('Arcadia ISRU Depth Check');
    await page.getByLabel('Research note body').fill('Need 1-15 m HF GPR overburden verification.');
    await page.getByRole('button', { name: 'Save Note Locally' }).click();
    await expect(page.getByText('Arcadia ISRU Depth Check')).toBeVisible();

    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('export-manifest').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toContain('terrabeyond-manifest');
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'research-workspace.png') });

    // Mobile 3D observatory screenshot
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId('mobile-nav-observe').click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'mobile-3d-observatory.png') });
  });

  test('has zero horizontal overflow across all 11 required responsive viewports', async ({
    page,
  }) => {
    for (const vp of VIEWPORTS) {
      await page.setViewportSize(vp);
      await page.goto('/?renderer=2d');
      await expect(page.getByTestId('observatory-2d-fallback')).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow, `Horizontal overflow at ${vp.width}x${vp.height}`).toBe(false);
    }
  });

  test('passes automated WCAG 2.2 AA accessibility checks on all 4 sections', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/?renderer=2d');

    for (const tab of ['observe', 'discover', 'explore', 'research'] as const) {
      await page.getByTestId(`nav-${tab}`).click();
      await page.waitForTimeout(300);
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
        .exclude('.ol-viewport') // third-party OpenLayers canvas controls
        .analyze();
      expect(results.violations, `Axe violations on ${tab}`).toEqual([]);
    }

    // Verify Observe Scientific Map & Observations modes also pass WCAG 2.2 AA
    await page.getByTestId('nav-observe').click();
    await page.getByTestId('observe-mode-map').click();
    await expect(page.getByTestId('discover-openlayers-map')).toBeVisible();
    const mapA11y = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .exclude('.ol-viewport')
      .analyze();
    expect(mapA11y.violations, 'Axe violations on observe-mode-map').toEqual([]);

    await page.getByTestId('observe-mode-observations').click();
    await expect(page.getByTestId('observation-viewer')).toBeVisible();
    const obsA11y = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(obsA11y.violations, 'Axe violations on observe-mode-observations').toEqual([]);
  });
});
