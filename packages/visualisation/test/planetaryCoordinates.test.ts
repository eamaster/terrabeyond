import { describe, expect, it } from 'vitest';
import { getPlanetaryLayer, getTileMatrixDefinition } from '@terrabeyond/domain';
import {
  buildLayerTileUrl,
  computeBodyCoordinateTuple,
  computeFootprintAreaKm2,
  computePlanetaryGreatCircleKm,
  latLonToTileCoord,
  normalizeBodyLongitudeDeg,
  normalizeFootprintAntimeridian,
  planetocentricToPlanetographicLatDeg,
  planetographicToPlanetocentricLatDeg,
  tileCoordToLatLonBounds,
} from '../src/index.js';

describe('@terrabeyond/visualisation planetary coordinate & tile math', () => {
  it('round-trips planetocentric and planetographic latitudes accurately on ellipsoidal bodies', () => {
    const latC = 40;
    const latG = planetocentricToPlanetographicLatDeg(latC, 3396.19, 3376.2);
    expect(latG).toBeGreaterThan(latC);
    const back = planetographicToPlanetocentricLatDeg(latG, 3396.19, 3376.2);
    expect(back).toBeCloseTo(latC, 9);
    expect(planetocentricToPlanetographicLatDeg(90, 6378.137, 6356.7523)).toBe(90);
    expect(planetographicToPlanetocentricLatDeg(-90, 6378.137, 6356.7523)).toBe(-90);
  });

  it('normalizes east_180, east_360, and west_360 longitudes and splits antimeridian boxes', () => {
    expect(normalizeBodyLongitudeDeg(270, 'east_180')).toBe(-90);
    expect(normalizeBodyLongitudeDeg(-90, 'east_360')).toBe(270);
    expect(normalizeBodyLongitudeDeg(0, 'west_360')).toBe(0);
    expect(normalizeBodyLongitudeDeg(90, 'west_360')).toBe(270);

    const fullBand = normalizeFootprintAntimeridian({
      latMinDeg: -90,
      latMaxDeg: 90,
      lonMinDeg: -180,
      lonMaxDeg: 180,
    });
    expect(fullBand).toEqual([{ latMinDeg: -90, latMaxDeg: 90, lonMinDeg: -180, lonMaxDeg: 180 }]);

    const primeMeridian = normalizeFootprintAntimeridian({
      latMinDeg: -7.6,
      latMaxDeg: 7.6,
      lonMinDeg: 359.999,
      lonMaxDeg: 17.608,
    });
    expect(primeMeridian.length).toBe(1);
    expect(primeMeridian[0]?.lonMinDeg).toBeCloseTo(-0.001, 3);
    expect(primeMeridian[0]?.lonMaxDeg).toBeCloseTo(17.608, 3);

    const split = normalizeFootprintAntimeridian({
      latMinDeg: -10,
      latMaxDeg: 10,
      lonMinDeg: 170,
      lonMaxDeg: 195,
    });
    expect(split.length).toBe(2);
    expect(split[0]?.lonMaxDeg).toBe(180);
    expect(split[1]?.lonMinDeg).toBe(-180);
    expect(split[1]?.lonMaxDeg).toBe(-165);

    const tuple = computeBodyCoordinateTuple('mars', 18.38, 77.58);
    expect(tuple.crsCode).toBe('urn:ogc:def:crs:EPSG::104905');
    expect(tuple.lonWest360Deg).toBeCloseTo(282.42, 4);
  });

  it('computes body-specific spherical distances and areas instead of Earth defaults', () => {
    const marsDist = computePlanetaryGreatCircleKm('mars', 0, 0, 0, 90);
    const earthDist = computePlanetaryGreatCircleKm('earth', 0, 0, 0, 90);
    expect(marsDist).toBeCloseTo((Math.PI / 2) * 3396.19, 2);
    expect(earthDist).toBeCloseTo((Math.PI / 2) * 6378.137, 2);
    expect(marsDist).toBeLessThan(earthDist * 0.6);

    const box = { latMinDeg: -10, latMaxDeg: 10, lonMinDeg: 0, lonMaxDeg: 10 };
    const marsArea = computeFootprintAreaKm2('mars', box);
    const earthArea = computeFootprintAreaKm2('earth', box);
    expect(marsArea).toBeCloseTo(699135.8, 0);
    expect(marsArea).toBeLessThan(earthArea * 0.35);
  });

  it('maps planetary coordinates to verified GIBS 512px and NASA Trek 256px tile matrices', () => {
    const gibsMatrix = getTileMatrixDefinition('gibs-epsg4326-250m')!;
    const gibsZ0 = latLonToTileCoord(gibsMatrix, 0, 0, -90);
    expect(gibsZ0).toEqual({ zoom: 0, row: 0, col: 0 });
    const bounds = tileCoordToLatLonBounds(gibsMatrix, 2, 1, 2);
    expect(bounds.latMaxDeg).toBeCloseTo(18, 4);

    const marsMatrix = getTileMatrixDefinition('trek-eq-default028mm-z7')!;
    // Jezero Crater (18.38 N, 77.58 E) -> at zoom 1 (4x2 tiles, 90 deg/tile): col 2, row 0
    const jezero = latLonToTileCoord(marsMatrix, 1, 18.38, 77.58);
    expect(jezero).toEqual({ zoom: 1, row: 0, col: 2 });

    const layer = getPlanetaryLayer('mars-trek-viking-color')!;
    const tileUrl = buildLayerTileUrl(layer, marsMatrix, jezero.zoom, jezero.row, jezero.col);
    expect(tileUrl).toBe(
      'https://trek.nasa.gov/tiles/Mars/EQ/Mars_Viking_MDIM21_ClrMosaic_global_232m/1.0.0/default/default028mm/1/0/2.jpg',
    );
  });
});
