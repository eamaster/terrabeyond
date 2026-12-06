export interface ObservationRasterMetadata {
  datasetId: string;
  targetBodyId: string;
  observationEpochUtc: string;
  crs: string;
  pixelResolutionM: number;
  unit: string;
  processingLevel: 'raw' | 'partially_processed' | 'calibrated' | 'derived';
  instrumentId: string;
  incidenceAngleDeg: number;
  isRadiometricallyCalibrated: boolean;
  isCoregistered: boolean;
  width: number;
  height: number;
  values: number[];
  validMask?: boolean[];
}

export interface ChangeCompatibilityReport {
  isQuantitativelyCompatible: boolean;
  mode: 'quantitative_change_detection' | 'qualitative_visual_comparison';
  passedChecks: string[];
  failedChecks: string[];
  disclosure: string;
}

export interface ChangeDetectionSummary {
  compatibility: ChangeCompatibilityReport;
  comparedPixelCount: number;
  excludedMaskedPixels: number;
  meanDelta: number | null;
  rmsDelta: number | null;
  maxAbsDelta: number | null;
  changedFractionAboveThreshold: number | null;
  unit: string | null;
  diffValues: Array<number | null>;
}

/**
 * Enforces all 10 scientific compatibility checks (§18) before allowing
 * quantitative change detection; otherwise falls back to qualitative visual comparison.
 */
export function evaluateChangeCompatibility(
  epochA: ObservationRasterMetadata,
  epochB: ObservationRasterMetadata,
): ChangeCompatibilityReport {
  const passedChecks: string[] = [];
  const failedChecks: string[] = [];

  const check = (name: string, ok: boolean, failReason: string) => {
    if (ok) passedChecks.push(name);
    else failedChecks.push(`${name}: ${failReason}`);
  };

  check('target_body', epochA.targetBodyId === epochB.targetBodyId, 'Different target bodies.');
  check(
    'crs_alignment',
    epochA.crs === epochB.crs,
    `CRS mismatch (${epochA.crs} vs ${epochB.crs}).`,
  );
  check(
    'spatial_registration',
    epochA.isCoregistered &&
      epochB.isCoregistered &&
      epochA.width === epochB.width &&
      epochA.height === epochB.height,
    'Images are not co-registered onto an identical pixel grid.',
  );
  const resRatio =
    Math.max(epochA.pixelResolutionM, epochB.pixelResolutionM) /
    Math.max(1e-6, Math.min(epochA.pixelResolutionM, epochB.pixelResolutionM));
  check(
    'resolution_compatibility',
    resRatio <= 2.0,
    `Resolution ratio ${resRatio.toFixed(2)}x exceeds 2.0x limit.`,
  );
  check(
    'radiometric_calibration',
    epochA.isRadiometricallyCalibrated &&
      epochB.isRadiometricallyCalibrated &&
      (epochA.processingLevel === 'calibrated' || epochA.processingLevel === 'derived') &&
      (epochB.processingLevel === 'calibrated' || epochB.processingLevel === 'derived'),
    'Uncalibrated or raw products cannot be subtracted quantitatively.',
  );
  check(
    'unit_equivalence',
    epochA.unit === epochB.unit,
    `Physical unit mismatch (${epochA.unit} vs ${epochB.unit}).`,
  );
  check(
    'instrument_consistency',
    epochA.instrumentId === epochB.instrumentId,
    `Different instruments (${epochA.instrumentId} vs ${epochB.instrumentId}) without cross-calibration.`,
  );
  const incDelta = Math.abs(epochA.incidenceAngleDeg - epochB.incidenceAngleDeg);
  check(
    'observation_geometry',
    incDelta <= 15,
    `Solar/radar incidence angle differs by ${incDelta.toFixed(1)} deg (> 15 deg threshold).`,
  );
  const tA = Date.parse(epochA.observationEpochUtc);
  const tB = Date.parse(epochB.observationEpochUtc);
  check(
    'temporal_ordering',
    Number.isFinite(tA) && Number.isFinite(tB) && tA !== tB,
    'Invalid or identical observation timestamps.',
  );
  check(
    'payload_integrity',
    epochA.values.length === epochA.width * epochA.height &&
      epochB.values.length === epochB.width * epochB.height,
    'Raster pixel array does not match declared dimensions.',
  );

  const isQuant = failedChecks.length === 0;
  return {
    isQuantitativelyCompatible: isQuant,
    mode: isQuant ? 'quantitative_change_detection' : 'qualitative_visual_comparison',
    passedChecks,
    failedChecks,
    disclosure: isQuant
      ? `All ${passedChecks.length} compatibility checks passed for quantitative differencing (${epochA.unit}).`
      : 'Compatibility checks failed; mode downgraded to Qualitative Visual Comparison. Do NOT infer quantitative physical change from these inputs.',
  };
}

/**
 * Computes bounded pixel-wise change statistics while respecting missing-data masks.
 */
export function computeBoundedGridChange(
  epochA: ObservationRasterMetadata,
  epochB: ObservationRasterMetadata,
  changeThreshold = 0.05,
): ChangeDetectionSummary {
  const compatibility = evaluateChangeCompatibility(epochA, epochB);
  if (!compatibility.isQuantitativelyCompatible) {
    return {
      compatibility,
      comparedPixelCount: 0,
      excludedMaskedPixels: 0,
      meanDelta: null,
      rmsDelta: null,
      maxAbsDelta: null,
      changedFractionAboveThreshold: null,
      unit: null,
      diffValues: [],
    };
  }

  const len = epochA.values.length;
  const diffValues: Array<number | null> = new Array(len);
  let sum = 0;
  let sumSq = 0;
  let maxAbs = 0;
  let validCount = 0;
  let maskedCount = 0;
  let changedCount = 0;

  for (let i = 0; i < len; i++) {
    const validA = epochA.validMask ? (epochA.validMask[i] ?? false) : true;
    const validB = epochB.validMask ? (epochB.validMask[i] ?? false) : true;
    const va = epochA.values[i];
    const vb = epochB.values[i];
    if (
      !validA ||
      !validB ||
      va === undefined ||
      vb === undefined ||
      !Number.isFinite(va) ||
      !Number.isFinite(vb)
    ) {
      diffValues[i] = null;
      maskedCount += 1;
      continue;
    }
    const d = vb - va;
    diffValues[i] = d;
    sum += d;
    sumSq += d * d;
    const absD = Math.abs(d);
    if (absD > maxAbs) maxAbs = absD;
    if (absD >= changeThreshold) changedCount += 1;
    validCount += 1;
  }

  if (validCount === 0) {
    return {
      compatibility,
      comparedPixelCount: 0,
      excludedMaskedPixels: maskedCount,
      meanDelta: null,
      rmsDelta: null,
      maxAbsDelta: null,
      changedFractionAboveThreshold: null,
      unit: epochA.unit,
      diffValues,
    };
  }

  return {
    compatibility,
    comparedPixelCount: validCount,
    excludedMaskedPixels: maskedCount,
    meanDelta: sum / validCount,
    rmsDelta: Math.sqrt(sumSq / validCount),
    maxAbsDelta: maxAbs,
    changedFractionAboveThreshold: changedCount / validCount,
    unit: epochA.unit,
    diffValues,
  };
}
