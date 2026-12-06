import { describe, expect, it } from 'vitest';
import { CURATED_DATASETS, ProviderError, fetchJsonWithResilience } from '../src/index.js';
import {
  SEED_RESEARCH_QUESTIONS,
  evaluateQuestionEvidence,
  recommendNextBestObservations,
} from '../../evidence/src/index.js';
import {
  computeBoundedGridChange,
  type ObservationRasterMetadata,
} from '../../observation/src/index.js';
import {
  LruTextureBudget,
  computeRenderOrbitPath,
  computeRenderSceneState,
  computeVisualRadius,
  getScaleModeMetadata,
} from '../../visualisation/src/index.js';

describe('Providers, Evidence, Observation & Visualisation edge branches', () => {
  it('covers retry, timeout, and network failures in fetchJsonWithResilience', async () => {
    let calls = 0;
    const retryOk = await fetchJsonWithResilience(
      'https://pds.nasa.gov/api/search/1/classes/collection?retry=1',
      (j) => j,
      {
        maxRetries: 1,
        fetchImpl: async () => {
          calls++;
          if (calls === 1) return new Response('bad gateway', { status: 502 });
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        },
      },
    );
    expect(retryOk).toEqual({ ok: true });

    await expect(
      fetchJsonWithResilience(
        'https://pds.nasa.gov/api/search/1/classes/collection?neterr=1',
        (j) => j,
        {
          maxRetries: 0,
          fetchImpl: async () => {
            throw new TypeError('socket closed');
          },
        },
      ),
    ).rejects.toBeInstanceOf(ProviderError);

    await expect(
      fetchJsonWithResilience(
        'https://pds.nasa.gov/api/search/1/classes/collection?biglen=1',
        (j) => j,
        {
          maxBytes: 20,
          fetchImpl: async () =>
            new Response('{"a":1}', { status: 200, headers: { 'content-length': '9999' } }),
        },
      ),
    ).rejects.toMatchObject({ code: 'RESPONSE_TOO_LARGE' });
  });

  it('covers all NBO candidate instrument modalities and empty weight guard', () => {
    for (const q of SEED_RESEARCH_QUESTIONS) {
      const ev = evaluateQuestionEvidence(q, CURATED_DATASETS);
      const recs = recommendNextBestObservations(ev, new Date('2025-01-01T00:00:00Z'), {
        uncertaintyReductionPotential: 0,
        geometricFeasibility: 0,
        instrumentSuitability: 0,
        explorationRelevance: 0,
      });
      expect(Array.isArray(recs)).toBe(true);
    }
  });

  it('covers all masked pixels in computeBoundedGridChange', () => {
    const a: ObservationRasterMetadata = {
      datasetId: 'a',
      targetBodyId: 'mars',
      observationEpochUtc: '2020-01-01T00:00:00Z',
      crs: 'MARS',
      pixelResolutionM: 100,
      unit: 'albedo',
      processingLevel: 'calibrated',
      instrumentId: 'odyssey-themis',
      incidenceAngleDeg: 40,
      isRadiometricallyCalibrated: true,
      isCoregistered: true,
      width: 2,
      height: 1,
      values: [0.1, 0.2],
      validMask: [false, false],
    };
    const b: ObservationRasterMetadata = {
      ...a,
      datasetId: 'b',
      observationEpochUtc: '2021-01-01T00:00:00Z',
    };
    const res = computeBoundedGridChange(a, b);
    expect(res.comparedPixelCount).toBe(0);
    expect(res.excludedMaskedPixels).toBe(2);
    expect(res.meanDelta).toBeNull();
  });

  it('covers visualisation relative_size, physical_distance Moon orbit, and LRU error guard', () => {
    const epoch = new Date('2025-01-01T00:00:00Z');
    expect(getScaleModeMetadata('relative_size').isVisuallyExaggerated).toBe(true);
    expect(computeVisualRadius('sun', 'relative_size')).toBeLessThanOrEqual(18);
    expect(computeVisualRadius('earth', 'physical_distance')).toBeGreaterThan(0);
    expect(computeRenderOrbitPath('sun', epoch, 'overview').length).toBe(0);
    expect(
      computeRenderOrbitPath('moon', epoch, 'physical_distance', { x: 1, y: 0, z: 0 }, 16).length,
    ).toBe(17);
    expect(computeRenderSceneState(['earth', 'moon'], epoch, 'relative_size').length).toBe(2);

    expect(() => new LruTextureBudget(0)).toThrow();
    const b = new LruTextureBudget<{ dispose: () => void }>(2);
    let disposed = 0;
    b.set('x', {
      dispose: () => {
        disposed++;
      },
    });
    b.set('x', {
      dispose: () => {
        disposed++;
      },
    });
    expect(disposed).toBe(1);
    expect(b.get('missing')).toBeUndefined();
  });
});
