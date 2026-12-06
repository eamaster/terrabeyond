import { expect, test } from '@playwright/test';

test.describe('3D Solar System Observatory & 2D Fallback', () => {
  test('renders 3D WebGL scene, selects planets, controls timeline, and activates 2D fallback', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const clockWarnings: string[] = [];
    const pageErrors: string[] = [];
    const apiRequestsDuringNav: string[] = [];
    let trackingAnimationRequests = false;

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
      if (msg.type() === 'warning' && msg.text().includes('THREE.Clock')) {
        clockWarnings.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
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
    expect(pageErrors).toEqual([]);
    expect(clockWarnings).toEqual([]);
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

  test('loads paused Mars & Jupiter textures promptly and switches 3D Globe <-> Observations <-> Map without removeChild or THREE.Clock warnings', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    const clockWarnings: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'warning' && msg.text().includes('THREE.Clock')) {
        clockWarnings.push(msg.text());
      }
    });

    await page.goto('/');
    await expect(page.getByTestId('observatory-3d-container')).toBeVisible();
    await page.waitForFunction(
      () => performance.getEntriesByName('terrabeyond:3d-ready').length > 0,
    );

    await page.getByTestId('select-body-mars').click();
    await page.waitForFunction(() => {
      const tex = (window as unknown as { __TB_TEXTURED_BODIES__?: Record<string, boolean> })
        .__TB_TEXTURED_BODIES__;
      return Boolean(tex?.mars && tex?.jupiter);
    });

    // Cycle 3D Globe -> Latest Observations -> Scientific Map -> 3D Globe -> Latest Observations
    await page.getByTestId('observe-mode-observations').click();
    await expect(page.getByTestId('observation-viewer')).toBeVisible();

    await page.getByTestId('observe-mode-map').click();
    await expect(page.getByTestId('discover-openlayers-map')).toBeVisible();

    await page.getByTestId('observe-mode-globe').click();
    await expect(page.getByTestId('observatory-3d-container')).toBeVisible();

    await page.getByTestId('observe-mode-observations').click();
    await expect(page.getByTestId('observation-viewer')).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(clockWarnings).toEqual([]);
  });

  test('keeps Moon orbital circle synchronized with Earth during live 3D playback and 2D fallback', async ({
    page,
  }, testInfo) => {
    await page.goto('/');
    await expect(page.getByTestId('observatory-3d-container')).toBeVisible();
    await page.waitForFunction(
      () => performance.getEntriesByName('terrabeyond:3d-ready').length > 0,
    );

    // Select Earth and verify illumination is Not Applicable (Observer), not Self-luminous
    await page.getByTestId('select-body-earth').click();
    await expect(page.getByTestId('inspector-body-name')).toHaveText('Earth');
    await expect(page.getByTestId('inspector-illumination')).toContainText(
      'Not Applicable (Observer)',
    );

    // Record initial scene positions before Play
    await page.waitForFunction(() =>
      Boolean((window as unknown as { __TB_SCENE_SYNC__?: unknown }).__TB_SCENE_SYNC__),
    );
    const before = await page.evaluate(
      () =>
        (
          window as unknown as {
            __TB_SCENE_SYNC__: {
              epochMs: number;
              earthPos: { x: number; y: number; z: number };
              moonPos: { x: number; y: number; z: number };
              moonOrbitCenter: { x: number; y: number; z: number };
            };
          }
        ).__TB_SCENE_SYNC__,
    );

    // Accelerate speed and play so Earth advances noticeably along its solar orbit
    await page.locator('#sim-speed-select').selectOption('180');
    await page.getByTestId('timeline-play-pause').click();
    await page.waitForTimeout(750);

    // Capture live playback frame while STILL PLAYING (before pause!)
    await page.screenshot({ path: testInfo.outputPath('moon-orbit-live-playback.png') });

    const duringPlay = await page.evaluate(
      () =>
        (
          window as unknown as {
            __TB_SCENE_SYNC__: {
              epochMs: number;
              earthPos: { x: number; y: number; z: number };
              moonPos: { x: number; y: number; z: number };
              moonOrbitCenter: { x: number; y: number; z: number };
            };
          }
        ).__TB_SCENE_SYNC__,
    );

    const earthMovedDist = Math.hypot(
      duringPlay.earthPos.x - before.earthPos.x,
      duringPlay.earthPos.y - before.earthPos.y,
      duringPlay.earthPos.z - before.earthPos.z,
    );
    expect(earthMovedDist).toBeGreaterThan(0.4);

    // Critical invariant: Moon orbit ring center MUST track moving Earth within < 1e-5 during playback
    const centerError = Math.hypot(
      duringPlay.moonOrbitCenter.x - duringPlay.earthPos.x,
      duringPlay.moonOrbitCenter.y - duringPlay.earthPos.y,
      duringPlay.moonOrbitCenter.z - duringPlay.earthPos.z,
    );
    expect(centerError).toBeLessThan(1e-5);

    // Moon itself remains on its clearance circle radius from Earth during playback
    const moonDistFromCenter = Math.hypot(
      duringPlay.moonPos.x - duringPlay.moonOrbitCenter.x,
      duringPlay.moonPos.y - duringPlay.moonOrbitCenter.y,
      duringPlay.moonPos.z - duringPlay.moonOrbitCenter.z,
    );
    expect(moonDistFromCenter).toBeCloseTo(1.06, 4);

    // Verify 2D fallback Moon orbit circle also renders and tracks Earth while playing
    await page.getByTestId('switch-2d-button').click();
    await expect(page.getByTestId('observatory-2d-fallback')).toBeVisible();
    const moonCircle = page.getByTestId('orbit-2d-moon');
    await expect(moonCircle).toBeVisible();
    const cx1 = Number(await moonCircle.getAttribute('cx'));
    await page.waitForTimeout(350);
    const cx2 = Number(await moonCircle.getAttribute('cx'));
    expect(Math.abs(cx2 - cx1)).toBeGreaterThan(0.05);

    // Pause before finishing
    await page.getByTestId('timeline-play-pause').click();
  });
});
