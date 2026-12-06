import { describe, expect, it } from 'vitest';
import { CURATED_DATASETS } from '@terrabeyond/providers';
import { SEED_RESEARCH_QUESTIONS } from '@terrabeyond/evidence';
import {
  computeBoundedGridChange,
  computeKnowledgeGapGrid,
  evaluateChangeCompatibility,
  type ObservationRasterMetadata,
} from '../src/index.js';

describe('@terrabeyond/observation knowledge-gap and change detection', () => {
  it('distinguishes confirmed coverage limits from unsearched archive uncertainty', () => {
    const comp = computeKnowledgeGapGrid(
      'mars',
      CURATED_DATASETS,
      SEED_RESEARCH_QUESTIONS,
      'comprehensive_indexed',
    );
    const partial = computeKnowledgeGapGrid(
      'venus',
      CURATED_DATASETS,
      SEED_RESEARCH_QUESTIONS,
      'partial_indexed',
    );
    expect(comp.cells.length).toBe(48); // 6 lat bands * 8 lon bands
    expect(comp.legendCounts.conflicting_evidence).toBeGreaterThan(0);
    expect(partial.legendCounts.unsearched_archive_uncertainty).toBeGreaterThan(0);
  });

  it('computes quantitative change only when all 10 compatibility checks pass', () => {
    const base: ObservationRasterMetadata = {
      datasetId: 'ds-a',
      targetBodyId: 'mars',
      observationEpochUtc: '2020-01-01T00:00:00Z',
      crs: 'MARS_2000_EQUIRECTANGULAR',
      pixelResolutionM: 100,
      unit: 'albedo',
      processingLevel: 'calibrated',
      instrumentId: 'odyssey-themis',
      incidenceAngleDeg: 45,
      isRadiometricallyCalibrated: true,
      isCoregistered: true,
      width: 2,
      height: 2,
      values: [0.2, 0.25, 0.3, 0.4],
      validMask: [true, true, true, false],
    };
    const epochB: ObservationRasterMetadata = {
      ...base,
      datasetId: 'ds-b',
      observationEpochUtc: '2022-01-01T00:00:00Z',
      values: [0.3, 0.25, 0.3, 0.9],
    };

    const summary = computeBoundedGridChange(base, epochB, 0.05);
    expect(summary.compatibility.isQuantitativelyCompatible).toBe(true);
    expect(summary.comparedPixelCount).toBe(3);
    expect(summary.excludedMaskedPixels).toBe(1);
    expect(summary.maxAbsDelta).toBeCloseTo(0.1, 6);
  });

  it('downgrades to qualitative visual comparison when uncalibrated or different instrument', () => {
    const a: ObservationRasterMetadata = {
      datasetId: 'a',
      targetBodyId: 'mars',
      observationEpochUtc: '2020-01-01T00:00:00Z',
      crs: 'CRS1',
      pixelResolutionM: 100,
      unit: 'DN',
      processingLevel: 'raw',
      instrumentId: 'inst-a',
      incidenceAngleDeg: 30,
      isRadiometricallyCalibrated: false,
      isCoregistered: false,
      width: 2,
      height: 1,
      values: [10, 20],
    };
    const b: ObservationRasterMetadata = {
      ...a,
      datasetId: 'b',
      observationEpochUtc: '2021-01-01T00:00:00Z',
      instrumentId: 'inst-b',
    };

    const report = evaluateChangeCompatibility(a, b);
    expect(report.isQuantitativelyCompatible).toBe(false);
    expect(report.mode).toBe('qualitative_visual_comparison');
    expect(report.failedChecks.length).toBeGreaterThanOrEqual(3);
  });
});
