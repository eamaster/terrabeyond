import type { ObservationRasterMetadata } from './changeDetection.js';

export interface SyntheticChangeDemoCase {
  id: string;
  label: string;
  isSyntheticDemo: true;
  provenanceNote: string;
  epochA: ObservationRasterMetadata;
  epochB: ObservationRasterMetadata;
}

/**
 * Synthetic educational raster grids used strictly to demonstrate the 10-check
 * scientific compatibility gate vs qualitative visual comparison fallback.
 * Never treated as calibrated real observations.
 */
export const SYNTHETIC_CHANGE_DEMO_CASES: Record<
  'mars_calibrated_demo' | 'venus_incompatible_demo',
  SyntheticChangeDemoCase
> = {
  mars_calibrated_demo: {
    id: 'mars_calibrated_demo',
    label: 'Demo: Co-Registered Albedo Grid (Passes 10 Compatibility Checks)',
    isSyntheticDemo: true,
    provenanceNote:
      'Synthetic 4x2 educational test grid styled after Odyssey THEMIS Mars seasonal frost albedo units; NOT a downloaded spacecraft image.',
    epochA: {
      datasetId: 'urn:terrabeyond:demo:themis-synthetic-2020',
      targetBodyId: 'mars',
      observationEpochUtc: '2020-04-10T00:00:00Z',
      crs: 'MARS_2000_EQUIRECTANGULAR',
      pixelResolutionM: 100,
      unit: 'bolometric_albedo',
      processingLevel: 'calibrated',
      instrumentId: 'odyssey-themis',
      incidenceAngleDeg: 52,
      isRadiometricallyCalibrated: true,
      isCoregistered: true,
      width: 4,
      height: 2,
      values: [0.34, 0.36, 0.31, 0.29, 0.38, 0.35, 0.3, 0.28],
      validMask: [true, true, true, true, true, true, true, false],
    },
    epochB: {
      datasetId: 'urn:terrabeyond:demo:themis-synthetic-2022',
      targetBodyId: 'mars',
      observationEpochUtc: '2022-03-22T00:00:00Z',
      crs: 'MARS_2000_EQUIRECTANGULAR',
      pixelResolutionM: 100,
      unit: 'bolometric_albedo',
      processingLevel: 'calibrated',
      instrumentId: 'odyssey-themis',
      incidenceAngleDeg: 55,
      isRadiometricallyCalibrated: true,
      isCoregistered: true,
      width: 4,
      height: 2,
      values: [0.22, 0.25, 0.21, 0.24, 0.26, 0.24, 0.22, 0.99],
      validMask: [true, true, true, true, true, true, true, false],
    },
  },
  venus_incompatible_demo: {
    id: 'venus_incompatible_demo',
    label: 'Demo: Cross-Instrument Radar vs UV (Blocked Quantitative Diff)',
    isSyntheticDemo: true,
    provenanceNote:
      'Synthetic educational mismatch fixture demonstrating why raw UV DN values cannot be subtracted from SAR backscatter dB.',
    epochA: {
      datasetId: 'urn:terrabeyond:demo:magellan-sar-synthetic',
      targetBodyId: 'venus',
      observationEpochUtc: '1991-02-01T00:00:00Z',
      crs: 'VENUS_2000',
      pixelResolutionM: 120,
      unit: 'sigma0_db',
      processingLevel: 'calibrated',
      instrumentId: 'magellan-sar',
      incidenceAngleDeg: 45,
      isRadiometricallyCalibrated: true,
      isCoregistered: true,
      width: 2,
      height: 2,
      values: [-8.2, -7.5, -9.1, -6.4],
    },
    epochB: {
      datasetId: 'urn:terrabeyond:demo:akatsuki-raw-synthetic',
      targetBodyId: 'venus',
      observationEpochUtc: '2018-06-01T00:00:00Z',
      crs: 'CLOUD_TOP_PROJECTED',
      pixelResolutionM: 12000,
      unit: 'DN',
      processingLevel: 'raw',
      instrumentId: 'akatsuki-uvi',
      incidenceAngleDeg: 18,
      isRadiometricallyCalibrated: false,
      isCoregistered: false,
      width: 2,
      height: 2,
      values: [140, 210, 90, 175],
    },
  },
};
