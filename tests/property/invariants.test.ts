import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  ALL_CELESTIAL_BODIES,
  auToKm,
  celsiusToKelvin,
  kelvinToCelsius,
  kmToAu,
  lightTimeSecondsFromKm,
  normalizeDeg360,
} from '@terrabeyond/domain';
import { computeBodyEphemeris, equatorialToEclipticJ2000 } from '@terrabeyond/astronomy';
import { computeTsiolkovskyMass } from '@terrabeyond/mission';
import { overviewRadiusFromAu } from '@terrabeyond/visualisation';

describe('Property-based scientific invariants', () => {
  it('maintains lossless AU<->km and K<->C round-trips', () => {
    fc.assert(
      fc.property(fc.double({ min: 1e-6, max: 1e6, noNaN: true }), (au) => {
        expect(kmToAu(auToKm(au))).toBeCloseTo(au, 8);
      }),
    );
    fc.assert(
      fc.property(fc.double({ min: -270, max: 6000, noNaN: true }), (c) => {
        expect(kelvinToCelsius(celsiusToKelvin(c))).toBeCloseTo(c, 8);
      }),
    );
  });

  it('keeps normalized angles in [0, 360) and light-time non-negative', () => {
    fc.assert(
      fc.property(fc.double({ min: -1e5, max: 1e5, noNaN: true }), (deg) => {
        const norm = normalizeDeg360(deg);
        expect(norm).toBeGreaterThanOrEqual(0);
        expect(norm).toBeLessThan(360);
      }),
    );
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1e11, noNaN: true }), (km) => {
        const lt = lightTimeSecondsFromKm(km);
        expect(lt).toBeGreaterThanOrEqual(0);
        expect(Number.isFinite(lt)).toBe(true);
      }),
    );
  });

  it('preserves Tsiolkovsky mass conservation wetMass = dryMass + propellantMass', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 25, noNaN: true }),
        fc.double({ min: 100, max: 3000, noNaN: true }),
        fc.double({ min: 100, max: 500000, noNaN: true }),
        (dv, isp, dry) => {
          const res = computeTsiolkovskyMass(dv, isp, dry);
          expect(res.propellantMassKg).toBeGreaterThanOrEqual(0);
          expect(res.wetMassKg).toBeCloseTo(dry + res.propellantMassKg, 6);
        },
      ),
    );
  });

  it('keeps overview radial mapping strictly monotonic and vector norm invariant under ecliptic rotation', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0.01, max: 40, noNaN: true }),
        fc.double({ min: 0.01, max: 40, noNaN: true }),
        (a, b) => {
          if (a + 1e-9 < b) {
            expect(overviewRadiusFromAu(a)).toBeLessThan(overviewRadiusFromAu(b));
          } else if (a <= b) {
            expect(overviewRadiusFromAu(a)).toBeLessThanOrEqual(overviewRadiusFromAu(b));
          }
        },
      ),
    );
    fc.assert(
      fc.property(
        fc.double({ min: -50, max: 50, noNaN: true }),
        fc.double({ min: -50, max: 50, noNaN: true }),
        fc.double({ min: -50, max: 50, noNaN: true }),
        (x, y, z) => {
          const rot = equatorialToEclipticJ2000({ x, y, z });
          expect(Math.hypot(rot.x, rot.y, rot.z)).toBeCloseTo(Math.hypot(x, y, z), 9);
        },
      ),
    );
  });

  it('produces finite non-negative distances across valid epochs for any celestial body', () => {
    const start = Date.parse('1950-01-01T00:00:00Z');
    const end = Date.parse('2050-01-01T00:00:00Z');
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: ALL_CELESTIAL_BODIES.length - 1 }),
        fc.integer({ min: start, max: end }),
        (idx, ms) => {
          const body = ALL_CELESTIAL_BODIES[idx]!;
          const eph = computeBodyEphemeris(body.id, new Date(ms));
          expect(eph.earthToTargetDistanceKm).toBeGreaterThanOrEqual(0);
          expect(Number.isFinite(eph.oneWayLightTimeSec)).toBe(true);
        },
      ),
      { numRuns: 30 },
    );
  });
});
