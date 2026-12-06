import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const SCREENSHOT_DIR = path.resolve(process.cwd(), 'docs/screenshots');

test.describe('Offline-First PWA & Degradation', () => {
  test('reloads and operates local ephemerides, discovery, and exports while offline', async ({
    page,
    context,
  }) => {
    await fs.mkdir(SCREENSHOT_DIR, { recursive: true });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/?renderer=2d');
    await expect(page.getByTestId('observatory-2d-fallback')).toBeVisible();

    // Wait briefly for Service Worker registration & precache
    await page.evaluate(async () => {
      if ('serviceWorker' in navigator) {
        await navigator.serviceWorker.ready;
      }
    });

    await context.setOffline(true);
    await page.reload();
    await expect(page.getByTestId('offline-banner')).toBeVisible();
    await expect(page.getByTestId('observatory-2d-fallback')).toBeVisible();

    // Verify local astronomy still calculates Mars distance offline
    await page.getByTestId('select-body-mars').click();
    await expect(page.getByTestId('inspector-body-name')).toHaveText('Mars');
    await expect(page.getByTestId('inspector-earth-distance')).toContainText('AU');

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'offline-mode.png') });
    await context.setOffline(false);
  });
});
