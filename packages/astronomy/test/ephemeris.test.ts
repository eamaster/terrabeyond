import { describe, expect, it } from 'vitest';
import {
  computeBodyEphemeris,
  computeBodyOrientation,
  computeGeocentricMoonAu,
  computeHeliocentricStateEqj,
  computeUpcomingAstronomicalEvents,
  equatorialToEclipticJ2000,
  sampleOrbitalPathEclipticAu,
} from '../src/index.js';

describe('@terrabeyond/astronomy ephemeris engine', () => {
  const epoch = new Date('2025-01-01T00:00:00Z');

  it('computes heliocentric, geocentric, and light-time metrics for all 8 planets + Moon + Pluto', () => {
    for (const id of [
      'sun',
      'mercury',
      'venus',
      'earth',
      'moon',
      'mars',
      'jupiter',
      'saturn',
      'uranus',
      'neptune',
      'pluto',
    ]) {
      const eph = computeBodyEphemeris(id, epoch);
      expect(eph.classification).toBe('calculated');
      expect(Number.isFinite(eph.earthToTargetDistanceKm)).toBe(true);
      expect(eph.oneWayLightTimeSec).toBeGreaterThanOrEqual(0);
      expect(eph.twoWayLightTimeSec).toBeCloseTo(eph.oneWayLightTimeSec * 2, 9);
    }

    const mars = computeBodyEphemeris('mars', epoch);
    expect(mars.earthToTargetDistanceAu).toBeGreaterThan(0.5);
    expect(mars.earthToTargetDistanceAu).toBeLessThan(2.8);
    expect(mars.oneWayLightTimeSec).toBeGreaterThan(200);

    const earth = computeBodyEphemeris('earth', epoch);
    expect(earth.earthToTargetDistanceAu).toBe(0);
    expect(earth.heliocentricDistanceAu).toBeCloseTo(0.9833, 3);
  });

  it('computes topocentric horizon and rise/transit/set when observer is provided', () => {
    const eph = computeBodyEphemeris('mars', epoch, {
      latitudeDeg: 35.6892,
      longitudeDeg: 51.389,
      elevationM: 1200,
    });
    expect(eph.observerHorizon).not.toBeNull();
    expect(eph.observerHorizon?.azimuthDeg).toBeGreaterThanOrEqual(0);
    expect(eph.observerHorizon?.azimuthDeg).toBeLessThanOrEqual(360);
    expect(eph.observerHorizon?.nextRiseUtc).toBeTruthy();
  });

  it('preserves vector norm under equatorial-to-ecliptic rotation', () => {
    const state = computeHeliocentricStateEqj('pluto', epoch);
    const ecl = equatorialToEclipticJ2000(state.positionAu);
    const n1 = Math.hypot(state.positionAu.x, state.positionAu.y, state.positionAu.z);
    const n2 = Math.hypot(ecl.x, ecl.y, ecl.z);
    expect(n2).toBeCloseTo(n1, 12);
  });

  it('computes Moon geocentric vector around ~384,400 km (~0.00257 AU)', () => {
    const moonGeo = computeGeocentricMoonAu(epoch);
    const distAu = Math.hypot(moonGeo.eclipticAu.x, moonGeo.eclipticAu.y, moonGeo.eclipticAu.z);
    expect(distAu).toBeGreaterThan(0.0023);
    expect(distAu).toBeLessThan(0.0028);
  });

  it('samples orbital paths safely for Pluto even near epoch bounds and computes orientation and events', () => {
    const marsOrbit = sampleOrbitalPathEclipticAu('mars', epoch, 64);
    expect(marsOrbit.length).toBe(65);
    const plutoCurrentOrbit = sampleOrbitalPathEclipticAu(
      'pluto',
      new Date('2026-12-06T00:00:00Z'),
      32,
    );
    expect(plutoCurrentOrbit.length).toBe(33);
    const plutoLateOrbit = sampleOrbitalPathEclipticAu(
      'pluto',
      new Date('2198-01-01T00:00:00Z'),
      16,
    );
    expect(plutoLateOrbit.length).toBe(17);
    const orient = computeBodyOrientation('mars', epoch);
    expect(orient.primeMeridianAngleDeg).toBeGreaterThanOrEqual(0);
    expect(orient.primeMeridianAngleDeg).toBeLessThan(360);

    const events = computeUpcomingAstronomicalEvents('mars', epoch);
    expect(events.length).toBeGreaterThanOrEqual(1);
  });

  it('rejects epochs outside validated range', () => {
    expect(() => computeBodyEphemeris('mars', new Date('1500-01-01T00:00:00Z'))).toThrow();
  });
});
