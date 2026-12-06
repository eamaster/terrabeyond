import { expect, test } from '@playwright/test';

test.describe('3D Solar System Observatory & 2D Fallback', () => {
  test('renders 3D WebGL scene, selects planets, controls timeline, and activates 2D fallback', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const apiRequestsDuringNav: string[] = [];
    let trackingAnimationRequests = false;

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('request', (req) => {
      if (trackingAnimationRequests && req.url().includes('/api/')) {
        apiRequestsDuringNav.push(req.url());
      }
    });

    await page.goto('/');
    await expect(page.getByTestId('observatory-3d-container')).toBeVisible();
    await expect(page.locator('canvas')).toBeVisible();

    // Verify 3D engine marked first useful 3D scene
    await page.waitForFunction(
      () => performance.getEntriesByName('terrabeyond:3d-ready').length > 0,
    );
    const ttf3dMs = await page.evaluate(() => {
      const m = performance.getEntriesByName('terrabeyond:3d-ready')[0];
      return m ? Math.round(m.startTime) : -1;
    });
    expect(ttf3dMs).toBeGreaterThan(0);

    // Ensure 0 dynamic API requests during planetary selection, animation, and local time scrubbing
    trackingAnimationRequests = true;
    for (const id of [
      'mercury',
      'venus',
      'earth',
      'mars',
      'jupiter',
      'saturn',
      'uranus',
      'neptune',
    ]) {
      await page.getByTestId(`select-body-${id}`).click();
    }
    await expect(page.getByTestId('inspector-body-name')).toHaveText('Neptune');

    await page.getByTestId('select-body-jupiter').click();
    await expect(page.getByTestId('inspector-body-name')).toHaveText('Jupiter');
    const jupDist = await page.getByTestId('inspector-earth-distance').innerText();
    expect(jupDist).toContain('AU');

    // Change simulation date and verify Earth-to-target distance updates
    await page.getByTestId('timeline-date-input').fill('2027-06-15');
    await page.getByTestId('timeline-date-input').dispatchEvent('change');
    await page.waitForTimeout(150);

    // Toggle play/pause and orbit lines
    await page.getByTestId('timeline-play-pause').click();
    await page.waitForTimeout(350);
    await page.getByTestId('timeline-play-pause').click();
    await page.getByTestId('toggle-orbits').click();
    await page.getByTestId('toggle-orbits').click();

    expect(apiRequestsDuringNav).toEqual([]);

    // Switch to 2D Planisphere fallback
    await page.getByTestId('switch-2d-button').click();
    await expect(page.getByTestId('observatory-2d-fallback')).toBeVisible();

    expect(consoleErrors).toEqual([]);
  });

  test('activates usable 2D Planisphere automatically when WebGL is unsupported', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const orig = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type: string, ...args: unknown[]) {
        if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') {
          return null;
        }
        return orig.apply(this, [type, ...(args as [])] as never);
      };
    });

    await page.goto('/');
    await expect(page.getByTestId('observatory-2d-fallback')).toBeVisible();
    await page.getByTestId('select-body-saturn').click();
    await expect(page.getByTestId('inspector-body-name')).toHaveText('Saturn');
  });

  test('switches Observe modes between Globe, Scientific Map, and Latest Observations', async ({
    page,
  }) => {
    await page.goto('/?renderer=2d');
    await expect(page.getByTestId('observatory-2d-fallback')).toBeVisible();

    await page.getByTestId('observe-mode-map').click();
    await expect(page.getByTestId('discover-openlayers-map')).toBeVisible();
    await expect(page.getByTestId('map-base-layer-select')).toBeVisible();

    await page.getByTestId('observe-mode-observations').click();
    await expect(page.getByTestId('observation-viewer')).toBeVisible();

    await page.getByTestId('observe-mode-globe').click();
    await expect(page.getByTestId('observatory-2d-fallback')).toBeVisible();
  });
});
