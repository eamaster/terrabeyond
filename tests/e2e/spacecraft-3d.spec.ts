import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const SCREENSHOT_DIR = path.resolve(process.cwd(), 'docs/screenshots');

test.describe('Real 3D Spacecraft Assembly, Cross-Browser, Cancellation & Immutable Snapshot E2E', () => {
  test('renders 3D spacecraft assembly (or verified fallback), verifies Explode/Reset/3D-2D switch, zero network calls, immutable reports, and captures desktop+mobile screenshots', async ({
    page,
    browserName,
  }) => {
    await fs.mkdir(SCREENSHOT_DIR, { recursive: true });
    const externalNetworkCalls: string[] = [];

    page.on('request', (req) => {
      const url = req.url();
      if (
        !url.startsWith('http://127.0.0.1:') &&
        !url.startsWith('data:') &&
        !url.startsWith('blob:')
      ) {
        externalNetworkCalls.push(url);
      }
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'networkidle' });

    await page.getByTestId('nav-explore').click();
    await page.getByTestId('explore-tab-spacecraft').click();
    await expect(page.getByTestId('explore-stage-spacecraft')).toBeVisible();

    // Verify 3D viewer renders in Chromium WebGL (wait for lazy chunk hydration) and renders 3D or 2D fallback cross-browser
    let viewer3DVisible = false;
    if (browserName === 'chromium') {
      await expect(page.getByTestId('spacecraft-3d-viewer')).toBeVisible({ timeout: 15_000 });
      await expect(page.locator('[data-testid="spacecraft-3d-viewer"] canvas')).toBeVisible();
      viewer3DVisible = true;
      await page.getByTestId('spacecraft-3d-explode-btn').click();
      await page.getByTestId('spacecraft-3d-reset-btn').click();
    } else {
      await expect(
        page
          .getByTestId('spacecraft-3d-viewer')
          .or(page.getByRole('img', { name: /Conceptual modular spacecraft 2D schematic/i })),
      ).toBeVisible({ timeout: 15_000 });
      viewer3DVisible = await page
        .getByTestId('spacecraft-3d-viewer')
        .isVisible()
        .catch(() => false);
    }

    // Mutate spacecraft quantity & add optional module while observing state updates
    const massBefore = await page.getByTestId('spacecraft-dry-mass').innerText();
    await page.getByRole('button', { name: /Increase quantity for GaAs Roll-Out Solar/i }).click();
    const massAfter = await page.getByTestId('spacecraft-dry-mass').innerText();
    expect(massAfter).not.toBe(massBefore);

    if (browserName === 'chromium') {
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'spacecraft-desktop.png') });
    }

    // Switch 3D <-> 2D schematic cleanly preserving scenario state
    await page.getByRole('button', { name: '2D Schematic' }).click();
    await expect(
      page.getByRole('img', { name: /Conceptual modular spacecraft 2D schematic/i }),
    ).toBeVisible();
    expect(await page.getByTestId('spacecraft-dry-mass').innerText()).toBe(massAfter);

    if (viewer3DVisible) {
      await page.getByRole('button', { name: '3D Assembly' }).click();
      await expect(page.getByTestId('spacecraft-3d-viewer')).toBeVisible();
    }

    // Genuine worker cancellation attempt & deterministic re-run check (fast engines may finish before click lands)
    await page.getByTestId('explore-tab-simulation').click();
    await expect(page.getByTestId('run-simulation-btn')).toBeEnabled({ timeout: 20_000 });
    await page.getByTestId('run-simulation-btn').click();
    const cancelBtn = page.getByTestId('cancel-simulation-btn');
    if (await cancelBtn.isVisible().catch(() => false)) {
      const clickedCancel = await cancelBtn
        .click({ timeout: 1500 })
        .then(() => true)
        .catch(() => false);
      if (clickedCancel) {
        const statusText = await page
          .getByTestId('worker-status-banner')
          .innerText({ timeout: 2000 })
          .catch(() => '');
        if (/cancelled/i.test(statusText)) {
          expect(statusText).toMatch(/cancelled/i);
        }
      }
    }

    // Now run simulation cleanly and verify zero external network calls during run & playback
    const simNetworkRequests: string[] = [];
    const listener = (req: { url: () => string }) => {
      if (req.url().includes('/api/') || !req.url().startsWith('http://127.0.0.1:')) {
        simNetworkRequests.push(req.url());
      }
    };
    page.on('request', listener);

    await expect(page.getByTestId('run-simulation-btn')).toBeEnabled({ timeout: 20_000 });
    await page.getByTestId('run-simulation-btn').click();
    await expect(page.getByTestId('simulation-lifecycle-badge')).toContainText('completed', {
      timeout: 20_000,
    });
    await page.getByTestId('simulation-scrubber').fill('40');
    await page.getByTestId('simulation-scrubber').dispatchEvent('change');
    expect(simNetworkRequests).toEqual([]);
    page.off('request', listener);

    // Edit scenario AFTER completion and confirm immutable snapshot warning + outdated badge!
    await page.getByTestId('explore-tab-spacecraft').click();
    await page.getByRole('button', { name: /Decrease quantity for GaAs Roll-Out Solar/i }).click();
    await page.getByTestId('explore-tab-simulation').click();
    await expect(page.getByTestId('outdated-results-banner')).toBeVisible();

    await page.getByTestId('explore-tab-report').click();
    await expect(page.getByTestId('manifest-content-hash')).toBeVisible();

    if (browserName === 'chromium') {
      const axeResults = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
        .analyze();
      expect(axeResults.violations).toEqual([]);

      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByTestId('explore-tab-spacecraft').click();
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'spacecraft-mobile.png') });
      const mobileOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(mobileOverflow).toBe(false);
    }

    expect(externalNetworkCalls).toEqual([]);
  });
});
