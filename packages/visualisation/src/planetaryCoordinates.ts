import {
  getReferenceFrameForBody,
  requireCelestialBody,
  type LongitudeConvention,
  type ObservationFootprint,
  type PlanetaryLayer,
  type TileMatrixDefinition,
} from '@terrabeyond/domain';

export interface GeodeticCoordinatePair {
  planetocentricLatDeg: number;
  planetographicLatDeg: number;
  lonEast180Deg: number;
  lonEast360Deg: number;
  lonWest360Deg: number;
  crsCode: string;
}

export interface TileCoord {
  zoom: number;
  row: number;
  col: number;
}

/**
 * Converts planetocentric latitude phi_c to planetographic latitude phi_g on a biaxial ellipsoid:
 *   tan(phi_g) = (a / b)^2 * tan(phi_c)
 */
export function planetocentricToPlanetographicLatDeg(
  centricLatDeg: number,
  equatorialRadiusKm: number,
  polarRadiusKm: number,
): number {
  const clamped = Math.max(-90, Math.min(90, centricLatDeg));
  if (Math.abs(clamped) >= 90 || Math.abs(equatorialRadiusKm - polarRadiusKm) < 1e-6) {
    return clamped;
  }
  const ratioSq = (equatorialRadiusKm / polarRadiusKm) ** 2;
  const rad = (clamped * Math.PI) / 180;
  return (Math.atan(ratioSq * Math.tan(rad)) * 180) / Math.PI;
}

/**
 * Converts planetographic latitude phi_g to planetocentric latitude phi_c:
 *   tan(phi_c) = (b / a)^2 * tan(phi_g)
 */
export function planetographicToPlanetocentricLatDeg(
  graphicLatDeg: number,
  equatorialRadiusKm: number,
  polarRadiusKm: number,
): number {
  const clamped = Math.max(-90, Math.min(90, graphicLatDeg));
  if (Math.abs(clamped) >= 90 || Math.abs(equatorialRadiusKm - polarRadiusKm) < 1e-6) {
    return clamped;
  }
  const ratioSq = (polarRadiusKm / equatorialRadiusKm) ** 2;
  const rad = (clamped * Math.PI) / 180;
  return (Math.atan(ratioSq * Math.tan(rad)) * 180) / Math.PI;
}

export function normalizeEast360(lonDeg: number): number {
  const mod = ((lonDeg % 360) + 360) % 360;
  return mod >= 360 ? 0 : mod;
}

export function normalizeEast180(lonDeg: number): number {
  const e360 = normalizeEast360(lonDeg);
  return e360 > 180 ? e360 - 360 : e360;
}

export function normalizeBodyLongitudeDeg(lonDeg: number, convention: LongitudeConvention): number {
  const e360 = normalizeEast360(lonDeg);
  switch (convention) {
    case 'east_180':
      return normalizeEast180(e360);
    case 'east_360':
      return e360;
    case 'west_360':
      return e360 === 0 ? 0 : 360 - e360;
  }
}

export function computeBodyCoordinateTuple(
  bodyId: string,
  centricLatDeg: number,
  eastLonDeg: number,
): GeodeticCoordinatePair {
  const frame = getReferenceFrameForBody(bodyId);
  const a = frame?.equatorialRadiusKm ?? 6378.137;
  const b = frame?.polarRadiusKm ?? a;
  const latC = Math.max(-90, Math.min(90, centricLatDeg));
  const latG = planetocentricToPlanetographicLatDeg(latC, a, b);
  const lonE360 = normalizeEast360(eastLonDeg);
  const lonE180 = normalizeEast180(lonE360);
  const lonW360 = lonE360 === 0 ? 0 : 360 - lonE360;
  return {
    planetocentricLatDeg: Number(latC.toFixed(5)),
    planetographicLatDeg: Number(latG.toFixed(5)),
    lonEast180Deg: Number(lonE180.toFixed(5)),
    lonEast360Deg: Number(lonE360.toFixed(5)),
    lonWest360Deg: Number(lonW360.toFixed(5)),
    crsCode: frame?.crsCode ?? 'IAU_UNKNOWN',
  };
}

/**
 * Splits a geographic bounding box across the +/-180 deg antimeridian into 1 or 2
 * non-wrapping segments in [-180, 180] longitude space (e.g. Magellan 359.999 -> 17.608).
 */
export function normalizeFootprintAntimeridian(
  fp: Pick<ObservationFootprint, 'latMinDeg' | 'latMaxDeg' | 'lonMinDeg' | 'lonMaxDeg'>,
): Array<{ latMinDeg: number; latMaxDeg: number; lonMinDeg: number; lonMaxDeg: number }> {
  const latMin = Math.max(-90, Math.min(fp.latMinDeg, fp.latMaxDeg));
  const latMax = Math.min(90, Math.max(fp.latMinDeg, fp.latMaxDeg));

  // Preserve full 360 global bands cleanly
  if (Math.abs(fp.lonMaxDeg - fp.lonMinDeg) >= 359.9) {
    return [{ latMinDeg: latMin, latMaxDeg: latMax, lonMinDeg: -180, lonMaxDeg: 180 }];
  }

  let minE = normalizeEast180(fp.lonMinDeg);
  let maxE = normalizeEast180(fp.lonMaxDeg);
  // Handle 180.0 / 360.0 endpoints properly
  if (fp.lonMinDeg === -180 && fp.lonMaxDeg === 180) {
    minE = -180;
    maxE = 180;
  }

  if (minE <= maxE) {
    return [{ latMinDeg: latMin, latMaxDeg: latMax, lonMinDeg: minE, lonMaxDeg: maxE }];
  }

  // Wraps across antimeridian (+/-180)
  return [
    { latMinDeg: latMin, latMaxDeg: latMax, lonMinDeg: minE, lonMaxDeg: 180 },
    { latMinDeg: latMin, latMaxDeg: latMax, lonMinDeg: -180, lonMaxDeg: maxE },
  ];
}

function getBodyRadiusKm(bodyId: string): number {
  const frame = getReferenceFrameForBody(bodyId);
  if (frame) return frame.equatorialRadiusKm;
  const body = requireCelestialBody(bodyId);
  return body.physical.meanRadiusKm.status === 'available'
    ? body.physical.meanRadiusKm.value
    : 6371;
}

/**
 * Body-specific spherical Haversine distance in km (never uses Earth radius for Mars/Moon/Mercury).
 */
export function computePlanetaryGreatCircleKm(
  bodyId: string,
  lat1Deg: number,
  lon1Deg: number,
  lat2Deg: number,
  lon2Deg: number,
): number {
  const R = getBodyRadiusKm(bodyId);
  const toRad = Math.PI / 180;
  const dLat = (lat2Deg - lat1Deg) * toRad;
  const dLon = (lon2Deg - lon1Deg) * toRad;
  const phi1 = lat1Deg * toRad;
  const phi2 = lat2Deg * toRad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

/**
 * Exact spherical zone rectangle area on target body sphere:
 *   A = R^2 * |dlon_rad| * |sin(latMax) - sin(latMin)|
 */
export function computeFootprintAreaKm2(
  bodyId: string,
  fp: Pick<ObservationFootprint, 'latMinDeg' | 'latMaxDeg' | 'lonMinDeg' | 'lonMaxDeg'>,
): number {
  const R = getBodyRadiusKm(bodyId);
  const segments = normalizeFootprintAntimeridian(fp);
  let total = 0;
  for (const seg of segments) {
    const dLonRad = ((seg.lonMaxDeg - seg.lonMinDeg) * Math.PI) / 180;
    const sinDiff = Math.abs(
      Math.sin((seg.latMaxDeg * Math.PI) / 180) - Math.sin((seg.latMinDeg * Math.PI) / 180),
    );
    total += R * R * Math.max(0, dLonRad) * sinDiff;
  }
  return total;
}

export function latLonToTileCoord(
  matrixDef: TileMatrixDefinition,
  zoom: number,
  latDeg: number,
  lonDeg: number,
): TileCoord {
  const lvl =
    matrixDef.levels.find((l) => l.zoom === zoom) ?? matrixDef.levels[matrixDef.levels.length - 1]!;
  const lonSpanPerTile = lvl.tileWidthPx * lvl.resolutionDegPerPx;
  const latSpanPerTile = lvl.tileHeightPx * lvl.resolutionDegPerPx;

  const eastLon = normalizeEast180(lonDeg);
  const rawCol = Math.floor((eastLon - matrixDef.topLeftLonDeg) / lonSpanPerTile);
  const rawRow = Math.floor((matrixDef.topLeftLatDeg - latDeg) / latSpanPerTile);

  return {
    zoom: lvl.zoom,
    col: Math.max(0, Math.min(lvl.matrixWidth - 1, rawCol)),
    row: Math.max(0, Math.min(lvl.matrixHeight - 1, rawRow)),
  };
}

export function tileCoordToLatLonBounds(
  matrixDef: TileMatrixDefinition,
  zoom: number,
  row: number,
  col: number,
): { latMinDeg: number; latMaxDeg: number; lonMinDeg: number; lonMaxDeg: number } {
  const lvl =
    matrixDef.levels.find((l) => l.zoom === zoom) ?? matrixDef.levels[matrixDef.levels.length - 1]!;
  const lonSpanPerTile = lvl.tileWidthPx * lvl.resolutionDegPerPx;
  const latSpanPerTile = lvl.tileHeightPx * lvl.resolutionDegPerPx;

  const lonMinDeg = matrixDef.topLeftLonDeg + col * lonSpanPerTile;
  const lonMaxDeg = Math.min(180, lonMinDeg + lonSpanPerTile);
  const latMaxDeg = matrixDef.topLeftLatDeg - row * latSpanPerTile;
  const latMinDeg = Math.max(-90, latMaxDeg - latSpanPerTile);

  return { latMinDeg, latMaxDeg, lonMinDeg, lonMaxDeg };
}

export function buildLayerTileUrl(
  layer: PlanetaryLayer,
  matrixDef: TileMatrixDefinition | undefined,
  zoom: number,
  row: number,
  col: number,
  dateStr?: string | null,
): string {
  const timeVal =
    dateStr ?? layer.timeDimension.defaultDateStr ?? new Date().toISOString().slice(0, 10);
  return layer.urlTemplate
    .replace('{Time}', timeVal)
    .replace('{TIME}', timeVal)
    .replace('{TileMatrixSet}', matrixDef?.matrixSetId ?? 'default028mm')
    .replace('{TileMatrix}', String(zoom))
    .replace('{TileRow}', String(row))
    .replace('{TileCol}', String(col));
}
