import rawLayerCatalog from '../../../scientific-data/planetary-layers.json' with { type: 'json' };
import {
  DeliveryFreshnessStatus,
  ObservationProduct,
  PlanetaryLayer,
  PlanetaryLayerSchema,
  PlanetaryReferenceFrame,
  PlanetaryReferenceFrameSchema,
  TemporalContext,
  TileMatrixDefinition,
  TileMatrixDefinitionSchema,
} from './schemas.js';

const parsedCatalog = {
  referenceFrames: PlanetaryReferenceFrameSchema.array().parse(rawLayerCatalog.referenceFrames),
  tileMatrices: TileMatrixDefinitionSchema.array().parse(rawLayerCatalog.tileMatrices),
  layers: PlanetaryLayerSchema.array().parse(rawLayerCatalog.layers),
};

export const PLANETARY_REFERENCE_FRAMES: readonly PlanetaryReferenceFrame[] =
  parsedCatalog.referenceFrames;

export const TILE_MATRIX_DEFINITIONS: readonly TileMatrixDefinition[] = parsedCatalog.tileMatrices;

export const ALL_PLANETARY_LAYERS: readonly PlanetaryLayer[] = parsedCatalog.layers;

const frameByBody = new Map<string, PlanetaryReferenceFrame>(
  PLANETARY_REFERENCE_FRAMES.map((f) => [f.bodyId, f]),
);
const matrixById = new Map<string, TileMatrixDefinition>(
  TILE_MATRIX_DEFINITIONS.map((m) => [m.id, m]),
);
const layerById = new Map<string, PlanetaryLayer>(ALL_PLANETARY_LAYERS.map((l) => [l.id, l]));

export function getReferenceFrameForBody(bodyId: string): PlanetaryReferenceFrame | undefined {
  return frameByBody.get(bodyId.toLowerCase());
}

export function getTileMatrixDefinition(id: string): TileMatrixDefinition | undefined {
  return matrixById.get(id);
}

export function getPlanetaryLayer(id: string): PlanetaryLayer | undefined {
  return layerById.get(id);
}

export function getLayersForBody(bodyId: string): PlanetaryLayer[] {
  const norm = bodyId.toLowerCase();
  return ALL_PLANETARY_LAYERS.filter((l) => l.targetBodyId === norm);
}

/**
 * Computes delivery & freshness status WITHOUT conflating API retrieval success
 * with observational recency: historical mission products stay `historical_observation`,
 * cached products become `cached` or `stale` past expiry.
 */
export function evaluateFreshnessStatus(
  product: Pick<
    ObservationProduct,
    'deliveryStatus' | 'observationTimestampUtc' | 'freshnessExpiresAtUtc'
  >,
  nowMs = Date.now(),
  servedFromCache = false,
): DeliveryFreshnessStatus {
  if (
    product.deliveryStatus === 'reference_texture' ||
    product.deliveryStatus === 'unavailable' ||
    product.deliveryStatus === 'not_applicable'
  ) {
    return product.deliveryStatus;
  }

  const expiresMs = product.freshnessExpiresAtUtc
    ? Date.parse(product.freshnessExpiresAtUtc)
    : Number.NaN;
  const isExpired = Number.isFinite(expiresMs) && nowMs > expiresMs;

  if (product.deliveryStatus === 'historical_observation') {
    return 'historical_observation';
  }

  if (isExpired) {
    return 'stale';
  }

  if (servedFromCache) {
    return 'cached';
  }

  if (product.observationTimestampUtc) {
    const obsMs = Date.parse(product.observationTimestampUtc);
    if (Number.isFinite(obsMs)) {
      const ageHours = (nowMs - obsMs) / 3_600_000;
      if (product.deliveryStatus === 'near_real_time' && ageHours <= 6) {
        return 'near_real_time';
      }
      if (ageHours > 24 * 365 * 2) {
        return 'historical_observation';
      }
      return product.deliveryStatus === 'near_real_time'
        ? 'recently_published'
        : product.deliveryStatus;
    }
  }

  return product.deliveryStatus;
}

/**
 * Separates simulation epoch (orbital time) from observation acquisition timestamp
 * and warns clearly whenever displayed imagery differs materially from the simulation clock.
 */
export function computeEpochDivergenceWarning(
  simulationEpochUtc: string,
  observationTimestampUtc: string | null,
  publicationTimestampUtc: string | null,
  retrievalTimestampUtc: string,
  freshnessExpiresAtUtc: string | null,
  deliveryStatus: DeliveryFreshnessStatus,
  thresholdDays = 30,
): TemporalContext {
  const simMs = Date.parse(simulationEpochUtc);
  const obsMs = observationTimestampUtc ? Date.parse(observationTimestampUtc) : Number.NaN;

  let epochDivergenceDays: number | null = null;
  let divergenceWarning: string | null = null;

  if (Number.isFinite(simMs) && Number.isFinite(obsMs)) {
    epochDivergenceDays = Number((Math.abs(simMs - obsMs) / 86_400_000).toFixed(2));
    if (epochDivergenceDays >= thresholdDays) {
      divergenceWarning = `Imagery acquisition (${observationTimestampUtc!.slice(0, 10)}) differs by ${Math.round(epochDivergenceDays).toLocaleString('en-US')} days from simulation epoch (${simulationEpochUtc.slice(0, 10)}). Historical imagery does not show current or future simulated conditions.`;
    }
  } else if (deliveryStatus === 'reference_texture') {
    divergenceWarning =
      'Reference globe mosaic is a static multi-date compilation and is independent of simulation clock epoch.';
  }

  return {
    simulationEpochUtc,
    observationTimestampUtc,
    publicationTimestampUtc,
    retrievalTimestampUtc,
    freshnessExpiresAtUtc,
    deliveryStatus,
    epochDivergenceDays,
    divergenceWarning,
  };
}
