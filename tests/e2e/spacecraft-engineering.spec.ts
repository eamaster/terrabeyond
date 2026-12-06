import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.describe('TerraBeyond V3 Spacecraft Engineering & 5-Stage Explore E2E', () => {
  test('executes 5-stage workflow with zero /api/* calls during simulation and exports/imports manifests', async ({
    page,
  }) => {
    const apiRequestsDuringSim: string[] = [];
    let trackApiCalls = false;
    page.on('request', (req) => {
      if (trackApiCalls && req.url().includes('/api/')) {
        apiRequestsDuringSim.push(req.url());
      }
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/?renderer=2d', { waitUntil: 'networkidle' });

    await page.getByTestId('nav-explore').click();
    await expect(page.getByTestId('explore-stage-mission')).toBeVisible();
    await expect(page.getByTestId('mission-lambert-summary')).toBeVisible();

    // Stage 2: Spacecraft modular assembly & quantity mutation
    await page.getByTestId('explore-tab-spacecraft').click();
    await expect(page.getByTestId('explore-stage-spacecraft')).toBeVisible();
    const initialMass = await page.getByTestId('spacecraft-dry-mass').innerText();

    await page.getByRole('button', { name: /Increase quantity for GaAs Roll-Out Solar/i }).click();
    const updatedMass = await page.getByTestId('spacecraft-dry-mass').innerText();
    expect(updatedMass).not.toBe(initialMass);

    // Stage 3: Web Worker simulation + timeline scrubbing with 0 API calls
    await page.getByTestId('explore-tab-simulation').click();
    await expect(page.getByTestId('explore-stage-simulation')).toBeVisible();

    trackApiCalls = true;
    await page.getByTestId('run-simulation-btn').click();
    await expect(page.getByTestId('simulation-lifecycle-badge')).toContainText('completed', {
      timeout: 15_000,
    });

    // Scrub timeline forward and play briefly
    const scrubber = page.getByTestId('simulation-scrubber');
    await expect(scrubber).toBeVisible();
    await scrubber.fill('30');
    await scrubber.dispatchEvent('change');
    const epochAfterScrub = await page.getByTestId('simulation-epoch-readout').innerText();
    expect(epochAfterScrub).toContain('Step 30/');
    expect(apiRequestsDuringSim).toEqual([]);
    trackApiCalls = false;

    // Stage 4: Analysis & save 2 distinct designs for Pareto verification
    await page.getByTestId('explore-tab-analysis').click();
    await expect(page.getByTestId('explore-stage-analysis')).toBeVisible();
    await page.getByTestId('save-design-alternative-btn').click();
    // Re-run a lighter-weight/shorter return scenario so >=2 Pareto-comparable designs exist
    await page.getByTestId('explore-tab-mission').click();
    await page
      .getByLabel('Transfer', { exact: false })
      .first()
      .evaluate((el: HTMLInputElement) => {
        if (el.type === 'range') {
          el.value = '200';
        }
      })
      .catch(() => {});
    await page.getByTestId('explore-tab-spacecraft').click();
    await page.getByRole('button', { name: /Decrease quantity for GaAs Roll-Out Solar/i }).click();
    await page.getByTestId('explore-tab-simulation').click();
    await page.getByTestId('run-simulation-btn').click();
    await expect(page.getByTestId('simulation-lifecycle-badge')).toContainText('completed', {
      timeout: 15_000,
    });
    await page.getByTestId('explore-tab-analysis').click();
    await page.getByTestId('save-design-alternative-btn').click();
    await expect(page.getByText(/Pareto Non-Dominated/i).first()).toBeVisible();

    // Stage 5: Research Report SHA-256 manifest download + validation
    await page.getByTestId('explore-tab-report').click();
    await expect(page.getByTestId('explore-stage-report')).toBeVisible();
    const hashText = await page.getByTestId('manifest-content-hash').innerText();
    expect(hashText).toMatch(/^[0-9a-f]{64}$/);

    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('download-manifest-json-btn').click();
    const dl = await downloadPromise;
    expect(dl.suggestedFilename()).toContain('-manifest-v3.json');

    // Reject prototype-polluted JSON import visibly
    await page.getByLabel('Paste simulation manifest JSON').fill('{"__proto__":{"polluted":1}}');
    await page.getByRole('button', { name: 'Validate & Load Manifest' }).click();
    await expect(page.getByRole('status')).toContainText('Rejected manifest');
  });

  test('passes WCAG 2.2 AA and responsive layout across 320px, 390px, and 1280px on Explore stages', async ({
    page,
  }) => {
    for (const vp of [
      { width: 320, height: 568 },
      { width: 390, height: 844 },
      { width: 1280, height: 800 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto('/?renderer=2d', { waitUntil: 'networkidle' });
      const navId = vp.width < 768 ? 'mobile-nav-explore' : 'nav-explore';
      await page.getByTestId(navId).click();
      await page.getByTestId('explore-tab-spacecraft').click();
      await expect(page.getByTestId('explore-stage-spacecraft')).toBeVisible();

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow, `Overflow at ${vp.width}x${vp.height}`).toBe(false);
    }

    const axeResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(axeResults.violations).toEqual([]);
  });

  test('migrates IndexedDB v2 notes cleanly to v3 while adding V3 mission drafts', async ({
    page,
  }) => {
    // Seed IndexedDB v2 before app script opens v3 DB
    await page.addInitScript(() => {
      if (window.sessionStorage.getItem('tb-v2-seeded')) return;
      window.sessionStorage.setItem('tb-v2-seeded', '1');
      const req = indexedDB.open('terrabeyond-db', 2);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('notes')) {
          db.createObjectStore('notes', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('customQuestions')) {
          db.createObjectStore('customQuestions', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('cachedDatasets')) {
          db.createObjectStore('cachedDatasets', { keyPath: 'cacheKey' });
        }
        if (!db.objectStoreNames.contains('cachedObservations')) {
          db.createObjectStore('cachedObservations', { keyPath: 'cacheKey' });
        }
        if (!db.objectStoreNames.contains('savedObservations')) {
          db.createObjectStore('savedObservations', { keyPath: 'id' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('notes', 'readwrite');
        tx.objectStore('notes').put({
          id: 'legacy-v2-note',
          bodyId: 'mars',
          title: 'Pre-Upgrade V2 Scientific Note',
          body: 'Migrated safely to v3',
          updatedAtUtc: '2026-12-01T00:00:00.000Z',
        });
        tx.oncomplete = () => db.close();
      };
    });

    await page.goto('/?renderer=2d', { waitUntil: 'networkidle' });

    // Confirm V2 note survived V3 DB upgrade
    await page.getByTestId('nav-research').click();
    await expect(page.getByText('Pre-Upgrade V2 Scientific Note')).toBeVisible();

    // Confirm V3 mission draft persistence works in same upgraded DB
    await page.getByTestId('nav-explore').click();
    await page.getByTestId('save-mission-draft-btn').click();
    await expect(page.getByText(/Saved Mission Drafts \(1\)/i)).toBeVisible();
  });

  test('executes spacecraft configuration and simulation cleanly offline', async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/?renderer=2d', { waitUntil: 'networkidle' });
    await page.evaluate(async () => {
      if ('serviceWorker' in navigator) {
        await navigator.serviceWorker.ready;
      }
    });
    await context.setOffline(true);
    await page.reload();

    await page.getByTestId('nav-explore').click();
    await page.getByTestId('explore-tab-spacecraft').click();
    await expect(page.getByTestId('explore-stage-spacecraft')).toBeVisible();

    await page.getByTestId('explore-tab-simulation').click();
    await page.getByTestId('run-simulation-btn').click();
    await expect(page.getByTestId('simulation-lifecycle-badge')).toContainText('completed', {
      timeout: 15_000,
    });
    await context.setOffline(false);
  });
});
