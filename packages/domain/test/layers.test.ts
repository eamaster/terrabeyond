import { describe, expect, it } from 'vitest';
import {
  ALL_CELESTIAL_BODIES,
  ALL_PLANETARY_LAYERS,
  PLANETARY_REFERENCE_FRAMES,
  TILE_MATRIX_DEFINITIONS,
  computeEpochDivergenceWarning,
  evaluateFreshnessStatus,
  getLayersForBody,
  getPlanetaryLayer,
  getReferenceFrameForBody,
  getTileMatrixDefinition,
} from '../src/index.js';

describe('@terrabeyond/domain planetary layer registry and freshness semantics', () => {
  it('provides reference frames and at least one layer for all 11 primary bodies', () => {
    expect(PLANETARY_REFERENCE_FRAMES.length).toBe(ALL_CELESTIAL_BODIES.length);
    for (const body of ALL_CELESTIAL_BODIES) {
      expect(getReferenceFrameForBody(body.id)).toBeDefined();
      const layers = getLayersForBody(body.id);
      expect(layers.length).toBeGreaterThanOrEqual(1);
    }
    expect(TILE_MATRIX_DEFINITIONS.length).toBeGreaterThanOrEqual(6);
    expect(getTileMatrixDefinition('gibs-epsg4326-250m')?.levels.length).toBe(9);
    expect(getPlanetaryLayer('mars-trek-viking-color')?.crs).toBe('urn:ogc:def:crs:EPSG::104905');
  });

  it('never upgrades historical observations to live or near_real_time', () => {
    const hist = evaluateFreshnessStatus(
      {
        deliveryStatus: 'historical_observation',
        observationTimestampUtc: '1986-01-24T17:00:00Z',
        freshnessExpiresAtUtc: null,
      },
      Date.now(),
      false,
    );
    expect(hist).toBe('historical_observation');

    const histCached = evaluateFreshnessStatus(
      {
        deliveryStatus: 'historical_observation',
        observationTimestampUtc: '2012-08-06T00:00:00Z',
        freshnessExpiresAtUtc: null,
      },
      Date.now(),
      true,
    );
    expect(histCached).toBe('historical_observation');
  });

  it('downgrades expired near_real_time products to stale and cached hits to cached', () => {
    const now = Date.parse('2026-12-06T06:00:00Z');
    expect(
      evaluateFreshnessStatus(
        {
          deliveryStatus: 'near_real_time',
          observationTimestampUtc: '2026-12-06T05:30:00Z',
          freshnessExpiresAtUtc: '2026-12-06T06:15:00Z',
        },
        now,
        false,
      ),
    ).toBe('near_real_time');

    expect(
      evaluateFreshnessStatus(
        {
          deliveryStatus: 'near_real_time',
          observationTimestampUtc: '2026-12-06T05:30:00Z',
          freshnessExpiresAtUtc: '2026-12-06T06:15:00Z',
        },
        now,
        true,
      ),
    ).toBe('cached');

    expect(
      evaluateFreshnessStatus(
        {
          deliveryStatus: 'near_real_time',
          observationTimestampUtc: '2026-12-06T05:30:00Z',
          freshnessExpiresAtUtc: '2026-12-06T05:55:00Z',
        },
        now,
        true,
      ),
    ).toBe('stale');
    expect(
      evaluateFreshnessStatus(
        {
          deliveryStatus: 'reference_texture',
          observationTimestampUtc: null,
          freshnessExpiresAtUtc: null,
        },
        now,
        true,
      ),
    ).toBe('reference_texture');

    expect(
      evaluateFreshnessStatus(
        {
          deliveryStatus: 'recently_published',
          observationTimestampUtc: '2019-01-01T00:00:00Z',
          freshnessExpiresAtUtc: null,
        },
        now,
        false,
      ),
    ).toBe('historical_observation');

    expect(ALL_PLANETARY_LAYERS.length).toBeGreaterThanOrEqual(20);
  });

  it('emits an epoch divergence warning when simulation clock differs from observation date', () => {
    const ctx = computeEpochDivergenceWarning(
      '2031-08-01T00:00:00Z',
      '1989-08-25T00:00:00Z',
      null,
      '2026-12-06T06:00:00Z',
      null,
      'historical_observation',
    );
    expect(ctx.epochDivergenceDays).toBeGreaterThan(15000);
    expect(ctx.divergenceWarning).toContain('Historical imagery');

    const refCtx = computeEpochDivergenceWarning(
      '2031-08-01T00:00:00Z',
      null,
      null,
      '2026-12-06T06:00:00Z',
      null,
      'reference_texture',
    );
    expect(refCtx.divergenceWarning).toContain('Reference globe mosaic');
  });
});
